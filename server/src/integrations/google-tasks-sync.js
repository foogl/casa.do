// Zwei-Wege-Abgleich persönlicher To-do-Listen mit Google Tasks.
// Jede casadu-Liste mit account_id entspricht genau einer Google-Tasks-Liste.
// Lokale Änderungen setzen todos.dirty; Google-Änderungen erkennt der Abgleich an "updated".
// Bei Änderungen auf beiden Seiten gewinnt die jüngere.
import { q, one } from '../db.js';
import { seal } from '../crypto.js';
import { broadcast } from '../live.js';
import { hasTasksScope, listTasks, insertTask, patchTask, deleteTask } from './google.js';

export function taskFromGoogle(r) {
  return {
    title: String(r.title || '').trim().slice(0, 300) || '(ohne Titel)',
    notes: String(r.notes || '').slice(0, 4000),
    due: r.due ? String(r.due).slice(0, 10) : null, // Google speichert nur das Datum (Uhrzeit immer 00:00 UTC)
    done: r.status === 'completed',
    doneAt: r.completed ? new Date(r.completed) : null,
  };
}

const ymd = (d) => {
  if (!d) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function taskToGoogle(t) {
  const due = ymd(t.due_date);
  return {
    title: t.title,
    notes: t.notes || '',
    due: due ? `${due}T00:00:00.000Z` : null,
    status: t.done ? 'completed' : 'needsAction',
    ...(t.done ? {} : { completed: null }),
  };
}

const running = new Map();
const pendingSoon = new Map();

/** Abgleich einer Liste (je Liste höchstens einer gleichzeitig) */
export function syncTodoList(listId) {
  if (running.has(listId)) return running.get(listId);
  const p = doSync(listId).finally(() => running.delete(listId));
  running.set(listId, p);
  return p;
}

/** Nach einer lokalen Änderung kurz warten (mehrere Klicks bündeln), dann abgleichen */
export function syncSoon(listId) {
  if (process.env.NO_BACKGROUND_JOBS === '1') return;
  clearTimeout(pendingSoon.get(listId));
  pendingSoon.set(listId, setTimeout(() => {
    pendingSoon.delete(listId);
    syncTodoList(listId).catch(() => {});
  }, 3000));
}

async function doSync(listId) {
  const list = await one('SELECT * FROM todo_lists WHERE id = $1', [listId]);
  if (!list?.account_id) return { ok: true, skipped: true };
  const stats = { in: 0, out: 0, updatedIn: 0, updatedOut: 0, deletedIn: 0, deletedOut: 0 };
  try {
    const account = await one('SELECT * FROM integration_accounts WHERE id = $1', [list.account_id]);
    if (!account) throw new Error('Google-Konto nicht mehr verbunden');
    if (!hasTasksScope(account)) throw new Error('Für Google Tasks bitte das Google-Konto einmal neu verbinden (neue Berechtigung)');
    const gl = list.remote_id;

    // 1) In casadu gelöschte Aufgaben bei Google löschen
    for (const t of (await q('SELECT id, remote_id FROM todos WHERE list_id = $1 AND deleted', [listId])).rows) {
      if (t.remote_id) { await deleteTask(account, gl, t.remote_id); stats.deletedOut++; }
      await q('DELETE FROM todos WHERE id = $1', [t.id]);
    }

    const remote = new Map((await listTasks(account, gl)).map((r) => [r.id, r]));
    const local = (await q('SELECT * FROM todos WHERE list_id = $1 AND NOT deleted', [listId])).rows;

    for (const t of local) {
      if (!t.remote_id) {
        // 2) Neu in casadu → bei Google anlegen
        const r = await insertTask(account, gl, taskToGoogle(t));
        await q('UPDATE todos SET remote_id = $2, remote_updated = $3, dirty = (rev <> $4) WHERE id = $1', [t.id, r.id, r.updated, t.rev]);
        stats.out++;
        continue;
      }
      const r = remote.get(t.remote_id);
      remote.delete(t.remote_id);
      if (!r) {
        // 3) Bei Google gelöscht (oder vor über 30 Tagen erledigt) → auch hier weg
        await q('DELETE FROM todos WHERE id = $1', [t.id]);
        stats.deletedIn++;
        continue;
      }
      const remoteChanged = r.updated !== t.remote_updated;
      const localWins = t.dirty && (!remoteChanged || new Date(t.updated_at) >= new Date(r.updated));
      if (localWins) {
        const res = await patchTask(account, gl, t.remote_id, taskToGoogle(t));
        await q('UPDATE todos SET remote_updated = $2, dirty = (rev <> $3) WHERE id = $1', [t.id, res?.updated || r.updated, t.rev]);
        stats.updatedOut++;
      } else if (remoteChanged) {
        const g = taskFromGoogle(r);
        await q(
          `UPDATE todos SET title = $2, notes = $3, due_date = $4, done = $5, done_at = $6, remote_updated = $7, dirty = false, updated_at = now()
            WHERE id = $1 AND rev = $8`,
          [t.id, seal(g.title), seal(g.notes), g.due, g.done, g.doneAt, r.updated, t.rev],
        );
        stats.updatedIn++;
        // gespiegelte Haushaltsaufgabe in Google abgehakt → auch in casadu erledigen
        if (g.done && !t.done && t.chore_id) {
          const { todoDoneForChore } = await import('../chore-google.js');
          await todoDoneForChore(t.chore_id, list.user_id);
        }
      }
    }

    // 4) Neu bei Google → in casadu anlegen
    for (const r of remote.values()) {
      const g = taskFromGoogle(r);
      await q(
        `INSERT INTO todos (list_id, title, notes, due_date, done, done_at, remote_id, remote_updated, dirty)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false) ON CONFLICT (list_id, remote_id) DO NOTHING`,
        [listId, seal(g.title), seal(g.notes), g.due, g.done, g.doneAt, r.id, r.updated],
      );
      stats.in++;
    }

    await q('UPDATE todo_lists SET last_sync = now(), last_error = NULL WHERE id = $1', [listId]);
    if (stats.in || stats.updatedIn || stats.deletedIn) broadcast('todos');
    return { ok: true, ...stats };
  } catch (e) {
    await q('UPDATE todo_lists SET last_sync = now(), last_error = $2 WHERE id = $1', [listId, seal(String(e.message).slice(0, 300))]);
    return { ok: false, error: e.message };
  }
}

export async function syncAllTodoLists(log) {
  try { const { mirrorOpenChores } = await import('../chore-google.js'); await mirrorOpenChores(); } catch { /* optional */ }
  const r = await q('SELECT id, name FROM todo_lists WHERE account_id IS NOT NULL');
  for (const l of r.rows) {
    const res = await syncTodoList(l.id);
    if (!res.ok) log?.warn(`Google Tasks ${l.name}: ${res.error}`);
  }
}
