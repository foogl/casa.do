// Einmalige Haushaltsaufgaben erscheinen zusätzlich in Google Tasks der zuständigen Person,
// sofern sie Google Tasks verbunden hat. Dazu wird ein verknüpftes To-do (todos.chore_id) in ihrer
// Google-Liste angelegt; der normale To-do-Abgleich überträgt es. In der To-do-Ansicht von casadu
// wird es nicht doppelt angezeigt.
// Erledigt in Google → Aufgabe in casadu erledigt; erledigt/geändert/gelöscht in casadu → auch in Google.
import { q, one } from './db.js';
import { seal } from './crypto.js';
import { syncSoon } from './integrations/google-tasks-sync.js';

const ymd = (d) => {
  if (!d) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function googleListOf(userId) {
  if (!userId) return null;
  return one('SELECT id FROM todo_lists WHERE user_id = $1 AND account_id IS NOT NULL ORDER BY created_at LIMIT 1', [userId]);
}

/** Nach Anlegen/Ändern/Erledigen/Löschen einer Aufgabe aufrufen (Fehler dürfen die Aktion nie stören) */
export async function mirrorChore(choreId, { deleted = false } = {}) {
  try {
    const ch = deleted ? null : await one('SELECT * FROM chores WHERE id = $1', [choreId]);
    const link = await one(
      `SELECT t.*, l.user_id FROM todos t JOIN todo_lists l ON l.id = t.list_id WHERE t.chore_id = $1 AND NOT t.deleted`,
      [choreId],
    );
    const wanted = ch && !ch.repeat_unit;
    const list = wanted ? await googleListOf(ch.assignee) : null;

    if (link) {
      if (!ch || !list || link.list_id !== list.id) {
        // gelöscht, wiederkehrend geworden oder an jemand anderen gegeben → aus Google entfernen
        if (link.remote_id) await q('UPDATE todos SET deleted = true, chore_id = NULL WHERE id = $1', [link.id]);
        else await q('DELETE FROM todos WHERE id = $1', [link.id]);
        if (ch) await q('UPDATE chores SET google_for = NULL WHERE id = $1', [ch.id]);
        syncSoon(link.list_id);
        if (!list) return;
      } else {
        const due = ymd(ch.due_date);
        if (link.title !== ch.title || (link.notes || '') !== (ch.notes || '') || ymd(link.due_date) !== due || link.done !== ch.done) {
          await q(
            `UPDATE todos SET title = $2, notes = $3, due_date = $4, done = $5, done_at = CASE WHEN $5 THEN coalesce(done_at, now()) END,
                    dirty = true, rev = rev + 1, updated_at = now() WHERE id = $1`,
            [link.id, seal(ch.title), seal(ch.notes || ''), due, ch.done],
          );
          syncSoon(link.list_id);
        }
        return;
      }
    }
    // neu anlegen – aber nicht erneut, wenn es für diese Person schon einmal gespiegelt und in Google gelöscht wurde
    if (!list || ch.done || ch.google_for === ch.assignee) return;
    await q(
      `INSERT INTO todos (list_id, title, notes, due_date, chore_id) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [list.id, seal(ch.title), seal(ch.notes || ''), ymd(ch.due_date), ch.id],
    );
    await q('UPDATE chores SET google_for = $2 WHERE id = $1', [ch.id, ch.assignee]);
    syncSoon(list.id);
  } catch { /* Google-Spiegel ist optional */ }
}

/** Ein gespiegeltes To-do wurde (in Google oder in casadu) erledigt → Aufgabe erledigen */
export async function todoDoneForChore(choreId, userId) {
  if (!choreId) return;
  try {
    const ch = await one('SELECT done FROM chores WHERE id = $1', [choreId]);
    if (!ch || ch.done) return;
    const { completeChore } = await import('./routes/chores.js');
    await completeChore(choreId, userId);
    const { broadcast } = await import('./live.js');
    broadcast('chores');
  } catch { /* egal */ }
}

/** Offene einmalige Aufgaben, die noch nie gespiegelt wurden (z. B. nach dem Verbinden von Google) */
export async function mirrorOpenChores() {
  const rows = (await q('SELECT id FROM chores WHERE NOT done AND repeat_unit IS NULL AND assignee IS NOT NULL AND google_for IS DISTINCT FROM assignee')).rows;
  for (const r of rows) await mirrorChore(r.id);
}
