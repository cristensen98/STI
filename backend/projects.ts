import { Router, raw, type RequestHandler } from 'express';
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

const columns = ['Backlog', 'Planejamento', 'A fazer', 'Fazendo', 'Feito'];
const validName = (value: unknown) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 160;

function previewType(name: string, header: Buffer) {
  const hex = header.toString('hex');
  if (hex.startsWith('89504e470d0a1a0a')) return 'image/png';
  if (hex.startsWith('ffd8ff')) return 'image/jpeg';
  const signature = header.toString('latin1');
  if (/^GIF8[79]a/.test(signature)) return 'image/gif';
  if (signature.startsWith('RIFF') && signature.slice(8, 12) === 'WEBP') return 'image/webp';
  if (signature.startsWith('%PDF-')) return 'application/pdf';
  if (/\.(txt|csv|log|md)$/i.test(name)) return 'text/plain';
  return null;
}

export function projectRouter(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS project_tasks (
      id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects(id),
      title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', assigneeId TEXT, dueDate TEXT,
      stage TEXT NOT NULL DEFAULT 'Backlog' CHECK(stage IN ('Backlog','Planejamento','A fazer','Fazendo','Feito')),
      position INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS project_tasks_board ON project_tasks(projectId, stage, position);
    CREATE TABLE IF NOT EXISTS project_files (
      id TEXT PRIMARY KEY, taskId TEXT NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
      name TEXT NOT NULL, content BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS project_files_task ON project_files(taskId);
    CREATE TABLE IF NOT EXISTS project_comments (
      id INTEGER PRIMARY KEY, taskId TEXT NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
      authorId TEXT NOT NULL, author TEXT NOT NULL, body TEXT NOT NULL, createdAt TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS project_comments_task ON project_comments(taskId,id);
  `);
  const router = Router();
  if (!db.pragma('table_info(project_tasks)').some(column => column.name === 'assigneeIds')) {
    db.exec('ALTER TABLE project_tasks ADD COLUMN assigneeIds TEXT');
  }
  const members = (task: {assigneeIds?: string; assigneeId?: string}): string[] =>
    task.assigneeIds ? JSON.parse(task.assigneeIds) : task.assigneeId ? [task.assigneeId] : [];
  const canAttend = (stage: string, ids: string[], userId: string) =>
    stage !== 'Feito' && (stage !== 'Fazendo' || !ids.includes(userId));
  const staff = "SELECT id, name FROM users WHERE role IN ('Administrador','Técnico') AND status = 'Ativo'";
  router.get('/', (_req, res) => {
    res.json(db.prepare('SELECT id, name FROM projects ORDER BY name COLLATE NOCASE, id').all());
  });
  router.post('/', (req, res) => {
    if (!validName(req.body?.name)) return res.status(400).json({message: 'Informe um nome de até 160 caracteres.'});
    const project = { id: randomUUID(), name: req.body.name.trim() };
    db.prepare('INSERT INTO projects (id,name) VALUES (@id,@name)').run(project);
    res.status(201).json(project);
  });
  router.use('/:project', (req, res, next) => {
    if (!db.prepare('SELECT 1 FROM projects WHERE id=?').get(req.params.project)) {
      return res.status(404).json({message: 'Projeto não encontrado.'});
    }
    next();
  });
  router.delete('/:project', (req, res) => {
    const { project } = req.params;
    db.transaction(() => {
      db.prepare('DELETE FROM project_comments WHERE taskId IN (SELECT id FROM project_tasks WHERE projectId=?)').run(project);
      db.prepare('DELETE FROM project_files WHERE taskId IN (SELECT id FROM project_tasks WHERE projectId=?)').run(project);
      db.prepare('DELETE FROM project_tasks WHERE projectId=?').run(project);
      db.prepare('DELETE FROM projects WHERE id=?').run(project);
    }).immediate();
    res.sendStatus(204);
  });
  const nextPosition = (project: string, stage: string) =>
    db.prepare('SELECT COALESCE(MAX(position),0)+1 FROM project_tasks WHERE projectId=? AND stage=?').pluck().get(project, stage);
  router.get('/:project', (req: any, res) => {
    const tasks = db.prepare('SELECT t.*, (SELECT COUNT(*) FROM project_comments c WHERE c.taskId=t.id) AS commentCount FROM project_tasks t WHERE projectId=? ORDER BY position,id').all(req.params.project)
      .map(task => {
        const assigneeIds = members(task);
        return {...task, assigneeIds, canAttend: canAttend(task.stage, assigneeIds, req.user.id)};
      });
    const files = db.prepare('SELECT f.id, f.taskId, f.name, length(f.content) AS size, substr(f.content,1,12) AS header FROM project_files f JOIN project_tasks t ON t.id=f.taskId WHERE t.projectId=? ORDER BY f.rowid').all(req.params.project)
      .map(({header, ...file}) => ({...file, preview: previewType(file.name, header)}));
    res.json({ columns, tasks, files, staff: db.prepare(staff + ' ORDER BY name').all() });
  });
  router.get('/:project/tasks/:task/files/:file', (req, res) => {
    const {project, task, file} = req.params;
    const row = db.prepare('SELECT f.name,f.content FROM project_files f JOIN project_tasks t ON t.id=f.taskId WHERE t.projectId=? AND t.id=? AND f.id=?').get(project,task,file);
    if (!row) return res.status(404).json({message: 'Anexo não encontrado.'});
    if (req.query.preview === '1') {
      const type = previewType(row.name, row.content.subarray(0,12));
      if (!type) return res.status(415).json({message:'Prévia indisponível.'});
      res.set({'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; frame-ancestors 'self'",'X-Content-Type-Options':'nosniff'});
      return res.type(type).send(type === 'text/plain' ? row.content.subarray(0,8192).toString('utf8') : row.content);
    }
    res.attachment(row.name).type('application/octet-stream').set('Cache-Control','private, no-store').send(row.content);
  });
  router.use('/:project/tasks/:task/comments', (req,res,next) => {
    if (!db.prepare('SELECT 1 FROM project_tasks WHERE id=? AND projectId=?').get(req.params.task,req.params.project)) {
      return res.status(404).json({message:'Tarefa não encontrada.'});
    }
    next();
  });
  router.get('/:project/tasks/:task/comments', (req,res) => {
    res.json(db.prepare('SELECT id,author,body,createdAt FROM project_comments WHERE taskId=? ORDER BY id').all(req.params.task));
  });
  router.post('/:project/tasks/:task/comments', (req: any,res) => {
    const body = req.body?.body;
    if (typeof body !== 'string' || !body.trim() || body.trim().length > 4000) return res.status(400).json({message:'Escreva um comentário de até 4.000 caracteres.'});
    const user = db.prepare('SELECT name FROM users WHERE id=?').get(req.user.id);
    if (!user) return res.status(403).json({message:'Usuário indisponível.'});
    const comment = {author:user.name,body:body.trim(),createdAt:new Date().toISOString()};
    const result = db.prepare('INSERT INTO project_comments(taskId,authorId,author,body,createdAt) VALUES (?,?,?,?,?)')
      .run(req.params.task,req.user.id,comment.author,comment.body,comment.createdAt);
    res.status(201).json({id:result.lastInsertRowid,...comment});
  });
  const readUpload: RequestHandler = async (req, res, next) => {
    if (!req.is('multipart/form-data')) return next();
    try {
      const form = await new Response(req.body, {headers: {'Content-Type': req.get('Content-Type')!}}).formData();
      const uploads = form.getAll('files');
      const files: {name: string; content: Buffer}[] = [];
      let total = 0;
      for (const upload of uploads) {
        if (typeof upload === 'string' || !upload.name || upload.name.length > 255 || /[\\/\x00-\x1f\x7f]/.test(upload.name)) {
          return res.status(400).json({message: 'Nome de arquivo inválido.'});
        }
        total += upload.size;
        if (total > 50 * 1024 * 1024) return res.status(413).json({message: 'Os anexos devem somar até 50 MiB.'});
        files.push({name: upload.name, content: Buffer.from(await upload.arrayBuffer())});
      }
      req.body = { title: form.get('title'), description: form.get('description') ?? '', assigneeIds: form.getAll('assigneeIds'), assigneeId: form.get('assigneeId') || null, dueDate: form.get('dueDate') || null };
      if (form.has('assigneeId') && !form.has('assigneeIds')) delete req.body.assigneeIds;
      res.locals.uploads = files;
      req.body.version = Number(form.get('version'));
      res.locals.uploadBytes = total;
    } catch { return res.status(400).json({message: 'Envio de arquivos inválido.'}); }
    next();
  };
  const saveDetails: RequestHandler = (req, res) => {
    const {title, description = '', dueDate = null} = req.body ?? {};
    if (!validName(title) || typeof description !== 'string' || description.length > 5000) {
      return res.status(400).json({message: 'Revise o título e a descrição da tarefa.'});
    }
    const {project, task} = req.params;
    const current = task && db.prepare('SELECT assigneeId,assigneeIds,version FROM project_tasks WHERE projectId=? AND id=?').get(project, task);
    if (task && (!current || current.version !== req.body?.version)) {
      return res.status(409).json({message: 'O cartão mudou. Reabra a edição no quadro atualizado.'});
    }
    const existing = current ? members(current) : [];
    const requested = req.body.assigneeIds ?? (req.body.assigneeId == null ? [] : [req.body.assigneeId]);
    if (!Array.isArray(requested) || requested.some(id => typeof id !== 'string' || (!existing.includes(id) && !db.prepare(staff + ' AND id=?').get(id)))) {
      return res.status(400).json({message: 'Responsável inválido.'});
    }
    if (dueDate !== null && (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
        !Number.isFinite(Date.parse(dueDate)) || new Date(dueDate).toISOString().slice(0,10) !== dueDate)) {
      return res.status(400).json({message: 'Prazo inválido.'});
    }
    const ids = [...new Set(requested)];
    const assigneeId = ids[0] ?? null;
    const id = task || randomUUID();
    const status = db.transaction(() => {
      if (task) {
        const storedBytes = db.prepare('SELECT COALESCE(SUM(length(content)),0) FROM project_files WHERE taskId=?').pluck().get(task);
        if (storedBytes + (res.locals.uploadBytes ?? 0) > 50 * 1024 * 1024) return 413;
        const result = db.prepare('UPDATE project_tasks SET title=?,description=?,assigneeId=?,dueDate=?,version=version+1 WHERE projectId=? AND id=? AND version=?')
          .run(title.trim(), description.trim(), assigneeId, dueDate, project, task, req.body.version);
        if (!result.changes) return 409;
      } else db.prepare('INSERT INTO project_tasks (id,projectId,title,description,assigneeId,dueDate,position) VALUES (?,?,?,?,?,?,?)')
        .run(id, req.params.project, title.trim(), description.trim(), assigneeId, dueDate, nextPosition(req.params.project, columns[0]));
      db.prepare('UPDATE project_tasks SET assigneeIds=? WHERE id=?').run(JSON.stringify(ids), id);
      const insert = db.prepare('INSERT INTO project_files (id,taskId,name,content) VALUES (?,?,?,?)');
      for (const file of res.locals.uploads ?? []) insert.run(randomUUID(), id, file.name, file.content);
      return task ? 204 : 201;
    }).immediate();
    if (status === 413) return res.status(413).json({message: 'Os anexos devem somar até 50 MiB por tarefa.'});
    if (status === 409) return res.status(409).json({message: 'O cartão mudou. Reabra a edição no quadro atualizado.'});
    if (status === 204) return res.sendStatus(204);
    res.status(201).json({id});
  };
  const taskBody = raw({type:'multipart/form-data', limit:'51mb'});
  router.post('/:project/tasks', taskBody, readUpload, saveDetails);
  router.put('/:project/tasks/:task', taskBody, readUpload, saveDetails);
  router.post('/:project/tasks/:task/attend', (req: any,res) => {
    const {project,task} = req.params;
    const status = db.transaction(() => {
      const row = db.prepare('SELECT * FROM project_tasks WHERE projectId=? AND id=?').get(project,task);
      if (!row) return 404;
      const ids = members(row);
      if (!canAttend(row.stage,ids,req.user.id) || row.version !== req.body?.version) return 409;
      if (!db.prepare(staff + ' AND id=?').get(req.user.id)) return 403;
      if (!ids.includes(req.user.id)) ids.push(req.user.id);
      const position = row.stage === 'Fazendo' ? row.position : nextPosition(project,'Fazendo');
      db.prepare("UPDATE project_tasks SET assigneeId=?, assigneeIds=?, stage='Fazendo',position=?,version=version+1 WHERE id=?")
        .run(ids[0], JSON.stringify(ids), position, task);
      return 204;
    }).immediate();
    if (status !== 204) return res.status(status).json({message:'Atendimento indisponível. Confira o quadro atualizado.'});
    res.sendStatus(204);
  });
  router.patch('/:project/tasks/:task', (req, res) => {
    const {stage, version, raise} = req.body ?? {};
    const {beforeId} = req.body ?? {};
    if (beforeId !== undefined && (raise !== undefined || (beforeId !== null && typeof beforeId !== 'string'))) {
      return res.status(400).json({message: 'Posição inválida.'});
    }
    if (!columns.includes(stage) || !Number.isSafeInteger(version) || (raise !== undefined && (raise !== true || stage !== columns[0]))) {
      return res.status(400).json({message: 'Movimentação inválida.'});
    }
    const {project, task} = req.params;
    const changed = db.transaction(() => {
      const current = db.prepare('SELECT stage,version,position FROM project_tasks WHERE id=? AND projectId=?').get(task, project);
      if (!current || current.version !== version || (raise && current.stage !== columns[0])) return false;
      let position = current.position;
      if (beforeId !== undefined) {
        if (beforeId === task) return current.stage === stage;
        if (beforeId === null) position = nextPosition(project, stage);
        else {
          const anchor = db.prepare('SELECT position FROM project_tasks WHERE projectId=? AND stage=? AND id=?').get(project, stage, beforeId);
          if (!anchor) return false;
          position = anchor.position;
          db.prepare('UPDATE project_tasks SET position=position+1 WHERE projectId=? AND stage=? AND position>=?')
            .run(project, stage, position);
        }
      } else if (raise) {
        const previous = db.prepare('SELECT id,position FROM project_tasks WHERE projectId=? AND stage=? AND position<? ORDER BY position DESC LIMIT 1')
          .get(project, stage, position);
        if (previous) {
          db.prepare('UPDATE project_tasks SET position=?,version=version+1 WHERE id=?').run(position, previous.id);
          position = previous.position;
        }
      } else if (stage !== current.stage) position = nextPosition(project, stage);
      db.prepare('UPDATE project_tasks SET stage=?,position=?,version=version+1 WHERE id=?').run(stage, position, task);
      return true;
    }).immediate();
    if (!changed) return res.status(409).json({message: 'O cartão mudou. Confira o quadro atualizado.'});
    res.sendStatus(204);
  });
  return router;
}
