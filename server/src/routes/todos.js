// Persönliche To-dos: jede Person sieht nur ihre eigenen Listen.
// Listen mit account_id werden mit Google Tasks abgeglichen.
import { z } from 'zod';
import { q, one } from '../db.js';
import { requireUser } from '../auth.js';
import { seal } from '../crypto.js';
import { broadcast } from '../live.js';
import { syncSoon, syncTodoList } from '../integrations/google-tasks-sync.js';
import { todoDoneForChore } from '../chore-google.js';

const ymd = (d) => {
  if (!d) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const todoToApi = (t) => ({
  id: t.id, listId: t.list_id, title: t.title, notes: t.notes, dueDate: ymd(t.due_date),
  done: t.done, doneAt: t.done_at, createdAt: t.created_at,
});

const todoSchema = z.object({
  listId: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(300),
  notes: z.string().max(4000).optional().default(''),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().default(null),
});

/** Eigene Listen; legt beim ersten Mal „Meine To-dos“ an */
export async function myLists(userId) {
  let rows = (await q('SELECT * FROM todo_lists WHERE user_id = $1 ORDER BY (account_id IS NULL), created_at', [userId])).rows;
  if (!rows.length) {
    await q('INSERT INTO todo_lists (user_id, name) VALUES ($1, $2)', [userId, seal('Meine To-dos')]);
    rows = (await q('SELECT * FROM todo_lists WHERE user_id = $1', [userId])).rows;
  }
  return rows;
}

/** Offene To-dos + in den letzten 14 Tagen erledigte */
export async function myTodos(userId) {
  return (await q(
    `SELECT t.* FROM todos t JOIN todo_lists l ON l.id = t.list_id
      WHERE l.user_id = $1 AND NOT t.deleted AND t.chore_id IS NULL AND (NOT t.done OR t.done_at IS NULL OR t.done_at > now() - interval '14 days')
      ORDER BY t.done, t.due_date NULLS LAST, t.created_at`,
    [userId],
  )).rows;
}

async function ownTodo(id, userId) {
  return one(
    `SELECT t.*, l.account_id FROM todos t JOIN todo_lists l ON l.id = t.list_id
      WHERE t.id = $1 AND l.user_id = $2 AND NOT t.deleted`,
    [id, userId],
  );
}

function changed(t, userId) {
  if (t.account_id) syncSoon(t.list_id);
  broadcast('todos', userId);
}

/** Erledigt / wieder offen (auch für die Android-App) */
export async function setTodoDone(id, userId, done = true) {
  const t = await ownTodo(id, userId);
  if (!t) return null;
  const row = await one(
    `UPDATE todos SET done = $2, done_at = CASE WHEN $2 THEN now() END, dirty = true, rev = rev + 1, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [id, !!done],
  );
  if (done && t.chore_id) await todoDoneForChore(t.chore_id, userId);
  changed(t, userId);
  return row;
}

export default async function todoRoutes(app) {
  app.register(async (priv) => {
    priv.addHook('preHandler', requireUser);

    priv.get('/api/todos', async (req) => {
      const uid = req.auth.user.id;
      const lists = await myLists(uid);
      const items = await myTodos(uid);
      return {
        lists: lists.map((l) => ({ id: l.id, name: l.name, google: !!l.account_id, lastSync: l.last_sync, lastError: l.last_error })),
        items: items.map(todoToApi),
      };
    });

    priv.post('/api/todos/lists', async (req, reply) => {
      const p = z.object({ name: z.string().trim().min(1).max(60) }).safeParse(req.body);
      if (!p.success) return reply.code(400).send({ error: 'Bitte einen Namen angeben' });
      const l = await one('INSERT INTO todo_lists (user_id, name) VALUES ($1, $2) RETURNING id', [req.auth.user.id, seal(p.data.name)]);
      broadcast('todos', req.auth.user.id);
      return { id: l.id };
    });

    priv.put('/api/todos/lists/:id', async (req, reply) => {
      const p = z.object({ name: z.string().trim().min(1).max(60) }).safeParse(req.body);
      if (!p.success) return reply.code(400).send({ error: 'Bitte einen Namen angeben' });
      await q('UPDATE todo_lists SET name = $3 WHERE id = $1 AND user_id = $2 AND account_id IS NULL', [req.params.id, req.auth.user.id, seal(p.data.name)]);
      broadcast('todos', req.auth.user.id);
      return { ok: true };
    });

    priv.delete('/api/todos/lists/:id', async (req, reply) => {
      const l = await one('SELECT * FROM todo_lists WHERE id = $1 AND user_id = $2', [req.params.id, req.auth.user.id]);
      if (!l) return reply.code(404).send({ error: 'Nicht gefunden' });
      if (l.account_id) return reply.code(400).send({ error: 'Google-Listen bitte unter Einstellungen → Integrationen ausschalten' });
      await q('DELETE FROM todo_lists WHERE id = $1', [l.id]);
      broadcast('todos', req.auth.user.id);
      return { ok: true };
    });

    priv.post('/api/todos/lists/:id/sync', async (req, reply) => {
      const l = await one('SELECT id FROM todo_lists WHERE id = $1 AND user_id = $2', [req.params.id, req.auth.user.id]);
      if (!l) return reply.code(404).send({ error: 'Nicht gefunden' });
      return syncTodoList(l.id);
    });

    priv.post('/api/todos', async (req, reply) => {
      const p = todoSchema.safeParse(req.body);
      if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
      const uid = req.auth.user.id;
      const lists = await myLists(uid);
      const list = p.data.listId ? lists.find((l) => l.id === p.data.listId) : lists[0];
      if (!list) return reply.code(404).send({ error: 'Liste nicht gefunden' });
      const row = await one(
        'INSERT INTO todos (list_id, title, notes, due_date) VALUES ($1,$2,$3,$4) RETURNING *',
        [list.id, seal(p.data.title), seal(p.data.notes), p.data.dueDate],
      );
      changed({ ...row, account_id: list.account_id }, uid);
      return todoToApi(row);
    });

    priv.put('/api/todos/:id', async (req, reply) => {
      const p = todoSchema.safeParse(req.body);
      if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
      const t = await ownTodo(req.params.id, req.auth.user.id);
      if (!t) return reply.code(404).send({ error: 'Nicht gefunden' });
      const row = await one(
        `UPDATE todos SET title = $2, notes = $3, due_date = $4, dirty = true, rev = rev + 1, updated_at = now() WHERE id = $1 RETURNING *`,
        [t.id, seal(p.data.title), seal(p.data.notes), p.data.dueDate],
      );
      changed(t, req.auth.user.id);
      return todoToApi(row);
    });

    priv.post('/api/todos/:id/done', async (req, reply) => {
      const row = await setTodoDone(req.params.id, req.auth.user.id, req.body?.done !== false);
      if (!row) return reply.code(404).send({ error: 'Nicht gefunden' });
      return todoToApi(row);
    });

    priv.delete('/api/todos/:id', async (req, reply) => {
      const t = await ownTodo(req.params.id, req.auth.user.id);
      if (!t) return reply.code(404).send({ error: 'Nicht gefunden' });
      if (t.remote_id) await q('UPDATE todos SET deleted = true WHERE id = $1', [t.id]);
      else await q('DELETE FROM todos WHERE id = $1', [t.id]);
      changed(t, req.auth.user.id);
      return { ok: true };
    });
  });
}
