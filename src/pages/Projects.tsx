import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlignLeft, MessageSquare, Paperclip, ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';

type Project = { id: string; name: string };
type Task = { id: string; title: string; description: string; stage: string; version: number; assigneeIds: string[]; commentCount: number; canAttend: boolean; dueDate: string | null };
type TaskFile = { id: string; taskId: string; name: string; size: number; preview: string | null };
type Board = { columns: string[]; tasks: Task[]; files: TaskFile[]; staff: Project[] };
const field = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900';
const primary = 'rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const panel = 'rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900';
const cardColors: Record<string, string> = {
  Backlog: 'bg-[#D4D4D4]',
  Planejamento: 'bg-[#DFCAFF]',
  'A fazer': 'bg-[#8BD4FF]',
  Fazendo: 'bg-[#FFBD89]',
  Feito: 'bg-[#ABEFBA]',
};

async function request(path: string, method = 'GET', body?: object) {
  const response = await apiFetch('/api/projects' + path, {
    method, headers: body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
    body: body instanceof FormData ? body : JSON.stringify(body)
  });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).message || 'Falha ao acessar projetos.');
  if (response.status !== 204) return response.json();
}

type TaskComment = { id: number; author: string; body: string; createdAt: string };

function Comments({path,onPublish}: {path: string; onPublish: () => void}) {
  const [items, setItems] = useState<TaskComment[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    request(path).then(data => active && setItems(data)).catch(e => active && setError(e.message))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [path]);
  async function publish(event: FormEvent) {
    event.preventDefault();
    setSending(true); setError('');
    try {
      const comment = await request(path, 'POST', {body:draft});
      setItems(previous => [...previous, comment]); setDraft('');
      onPublish();
    } catch (e) { setError(e.message); } finally { setSending(false); }
  }
  return <section className="space-y-3 border-t border-slate-300/40 pt-4">
    <h3 className="font-semibold">Comentários</h3>
    {loading ? <p>Carregando…</p> : !items.length && !error && <p className="text-sm">Nenhum comentário ainda.</p>}
    <ol className="space-y-2">{items.map(c => <li key={c.id} className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><strong className="text-sm">{c.author}</strong>
        <time className="text-xs" dateTime={c.createdAt}>{new Date(c.createdAt).toLocaleString('pt-BR')}</time></div>
      <p className="mt-1 whitespace-pre-wrap break-words">{c.body}</p>
    </li>)}</ol>
    <form onSubmit={publish} className="grid gap-2">
      <label className="grid gap-1 text-sm">Seu comentário<textarea rows={3} maxLength={4000} required disabled={sending} className={field} value={draft} onChange={e => setDraft(e.target.value)}/></label>
      {error && <p role="alert">{error}</p>}
      <button className={primary + ' justify-self-end'} disabled={loading || sending || !draft.trim()}>{sending ? 'Publicando…' : 'Publicar comentário'}</button>
    </form>
  </section>;
}

export default function Projects() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, select] = useState('');
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    request('').then((items: Project[]) => {
      if (active) { setProjects(items); select(items[0]?.id || ''); }
    }).catch(e => active && setError(e.message)).finally(() => active && setLoading(false));
    return () => { active = false; };
  }, []);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get('name');
    setBusy(true); setError('');
    try {
      const project = await request('', 'POST', {name});
      setProjects(items => [...items, project]); select(project.id); setCreating(false);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function deleteProject() {
    const project = projects.find(item => item.id === selected);
    if (busy || !project || !window.confirm(`Excluir o projeto “${project.name}” e todos os seus post-its? Esta ação é permanente.`)) return;
    setBusy(true);
    setError('');
    try {
      await request('/' + project.id, 'DELETE');
      const remaining = projects.filter(item => item.id !== project.id);
      setProjects(remaining);
      select(remaining[0]?.id || '');
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <section className="min-w-0 space-y-5 text-slate-900 dark:text-slate-100">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-3xl font-bold">Gestão de Projetos</h1>
      <button className={primary} disabled={loading} onClick={() => setCreating(true)}>Novo projeto</button>
    </header>
    {error && <p role="alert">{error}</p>}
    {creating && <form className={panel + ' flex flex-wrap gap-2'} onSubmit={create}>
      <input autoFocus required maxLength={160} aria-label="Nome do projeto" placeholder="Nome do projeto" name="name" className={field} />
      <button disabled={busy} className={primary}>Criar projeto</button>
      <button type="button" disabled={busy} onClick={() => setCreating(false)}>Cancelar</button>
    </form>}
    {loading ? <p>Carregando projetos…</p> : projects.length > 0 ? <>
      <div className="flex flex-wrap items-center gap-4">
      <label className="flex flex-wrap items-center gap-2 font-medium">Projeto
        <select disabled={busy} className={field + ' max-w-full'} value={selected} onChange={e => select(e.target.value)}>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <button type="button" disabled={busy} onClick={deleteProject}
        className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 disabled:opacity-50">
        <Trash2 size={16} aria-hidden="true" />Excluir projeto
      </button>
      </div>
      <div key={selected} className="space-y-4"><ProjectBoard id={selected}/></div>
    </> : !error && <p>Crie o primeiro projeto para abrir seu quadro.</p>}
  </section>;
}

function ProjectBoard({id}: {id: string}) {
  const [board, setBoard] = useState<Board>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [detail, setDetail] = useState<Task | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (detail) dialog.current?.showModal(); }, [detail]);
  const dragged = useRef<Task | null>(null);
  const path = '/' + id;
  useEffect(() => {
    let active = true;
    request(path).then(data => active && setBoard(data)).catch(e => active && setError(e.message));
    return () => { active = false; };
  }, [path]);
  async function save(url: string, method: string, body: object) {
    setError(''); setBusy(true);
    try {
      await request(url, method, body);
      if (method !== 'PATCH') { setAdding(false); setEditing(null); }
    } catch (e) { setError(e.message); }
    try { setBoard(await request(path)); } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  function submitDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const files = data.getAll('files').filter((item): item is File => item instanceof File && !!item.name);
    const storedBytes = board.files.filter(f => f.taskId === editing?.id).reduce((sum, f) => sum + f.size, 0);
    if (files.reduce((sum, file) => sum + file.size, storedBytes) > 50 * 1024 * 1024) {
      setError('Os anexos devem somar até 50 MiB por tarefa.'); return;
    }
    if (!files.length) data.delete('files');
    if (editing) data.set('version', String(editing.version));
    void save(path + '/tasks' + (editing ? '/' + editing.id : ''), editing ? 'PUT' : 'POST', data);
  }
  const detailColumn = board?.tasks.filter(task => task.stage === detail?.stage) ?? [];
  const detailOrder = detailColumn.findIndex(task => task.id === detail?.id);
  function move(task: Task, stage: string, beforeId: string | null = null) {
    if (!busy && beforeId !== task.id) void save(path + '/tasks/' + task.id, 'PATCH', {stage, version: task.version, beforeId});
  }
  return <>
    {error && <p role="alert" className="text-red-600">{error}</p>}
    {!board ? !error && <p>Carregando quadro…</p> : <>
      <button className={primary + ' inline-flex items-center gap-2'} disabled={busy} onClick={() => { setEditing(null); setAdding(true); }}><Plus size={16}/>Nova tarefa</button>
      {(adding || editing) && <form key={editing?.id || 'new'} className={panel + ' grid gap-3'} onSubmit={submitDetails}>
        <h2 className="font-semibold">{editing ? 'Editar post-it' : 'Nova tarefa'}</h2>
        <label className="grid gap-1">Título<input autoFocus name="title" defaultValue={editing?.title} required maxLength={160} className={field}/></label>
        <label className="grid gap-1">Descrição<textarea name="description" defaultValue={editing?.description} maxLength={5000} className={field}/></label>
        <label className="grid gap-1">{editing ? 'Adicionar anexos' : 'Anexos'} (até 50 MiB por tarefa)
          <input type="file" name="files" multiple className={field}/>
        </label>
        <div className="flex flex-wrap gap-3">
          <fieldset><legend>Responsáveis</legend><div className="mt-1 max-h-36 overflow-y-auto space-y-1">
            {[...board.staff, ...(editing?.assigneeIds || []).filter(id => !board.staff.some(p => p.id === id)).map(id => ({id,name:'Responsável indisponível'}))].map(p =>
              <label key={p.id} className="flex items-center gap-2"><input type="checkbox" name="assigneeIds" value={p.id} defaultChecked={editing?.assigneeIds.includes(p.id)}/>{p.name}</label>)}
          </div></fieldset>
          <label className="grid gap-1">Prazo<input className={field} type="date" name="dueDate" defaultValue={editing?.dueDate || ''}/></label>
        </div>
        <div className="flex gap-3"><button className={primary} disabled={busy}>{editing ? 'Salvar alterações' : 'Adicionar ao Backlog'}</button>
          <button type="button" disabled={busy} onClick={() => { setAdding(false); setEditing(null); }}>Cancelar</button></div>
      </form>}
      <div className="grid grid-cols-[repeat(5,minmax(195px,1fr))] gap-3 overflow-x-auto pb-4">
        {board.columns.map(stage => {
          const tasks = board.tasks.filter(t => t.stage === stage);
          return <section key={stage} className="relative min-h-64 overflow-hidden rounded-xl bg-[#EBEEF2] p-3 dark:bg-slate-800"
            onDragOver={e => { if (dragged.current && !busy) e.preventDefault(); }}
            onDrop={e => { e.preventDefault(); if (dragged.current) move(dragged.current, stage); dragged.current = null; }}>
            <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-1 ${cardColors[stage]}`}/>
            <h2 className="mb-3 flex items-center justify-between border-b border-slate-300/60 pb-2 font-bold dark:border-0 dark:pb-0">{stage}
              <span className={`min-w-6 rounded-full px-2 text-center text-sm leading-6 tabular-nums text-slate-900 ${cardColors[stage]}`}>{tasks.length}</span>
            </h2>
            <div className="space-y-3">{tasks.map((task, order) => {
              const names = task.assigneeIds.map(id => board.staff.find(person => person.id === id)?.name || 'Indisponível');
              const count = board.files.filter(file => file.taskId === task.id).length;
              return <article key={task.id} className={`flex h-32 cursor-pointer flex-col gap-2 rounded-md px-3 py-2.5 text-slate-900 shadow-sm ${cardColors[task.stage]}`}
              onClick={e => { if (!(e.target as Element).closest('button,select,option')) setDetail(task); }}
              draggable={!busy} onDragStart={e => { dragged.current = task; e.dataTransfer.setData('text/plain', task.id); }}
              onDrop={e => {
                if (!dragged.current) return;
                e.preventDefault(); e.stopPropagation();
                const bounds = e.currentTarget.getBoundingClientRect();
                const above = e.clientY < bounds.top + bounds.height / 2;
                if (dragged.current.id !== task.id) move(dragged.current, stage, above ? task.id : tasks[order + 1]?.id || null);
                dragged.current = null;
              }}
              onDragEnd={() => { dragged.current = null; }}>

              <div className="flex items-center gap-1 text-[10px] font-semibold">
                <span className="rounded-full bg-black/10 px-2 py-0.5">{stage}</span>
                {task.dueDate && <time title="Prazo" dateTime={task.dueDate} className="rounded-full bg-white/50 px-2 py-0.5">{task.dueDate.split('-').reverse().join('/')}</time>}
              </div>
              <h3 className="text-sm font-semibold leading-tight"><button className="line-clamp-2 text-left [overflow-wrap:anywhere]" aria-haspopup="dialog" onClick={() => setDetail(task)}>{task.title}</button></h3>
              <footer className="mt-auto flex min-h-7 items-center gap-2 text-sm">
                {task.description && <span title="Contém descrição" role="img" aria-label="Contém descrição"><AlignLeft size={15}/></span>}
                {count > 0 && <span className="inline-flex items-center gap-1" title={count + ' anexos'}><Paperclip size={15}/>{count}</span>}
                {task.commentCount > 0 && <span className="inline-flex items-center gap-1" title={task.commentCount + ' comentários'} aria-label={task.commentCount + ' comentários'}><MessageSquare size={15}/>{task.commentCount}</span>}
                <span className="ml-auto flex -space-x-1" title={names.join(', ')}>{names.slice(0,2).map((name,i) => <span key={task.assigneeIds[i]} aria-label={name} className="grid size-6 place-items-center rounded-full bg-white text-xs font-bold">
                  {name?.trim().split(/\s+/).filter((_, i, parts) => i === 0 || i === parts.length - 1).map(word => word[0]).join('').toUpperCase() || '?'}
                </span>)}{names.length > 2 && <span className="rounded-full bg-white px-1 text-xs">+{names.length-2}</span>}</span>
              </footer>
            </article>})}</div>
          </section>;
        })}
      </div>
      {detail && <dialog ref={dialog} aria-labelledby="postit-title" onClose={() => setDetail(null)}
        className={panel + ' fixed inset-0 m-auto max-h-[90vh] w-[min(54rem,94vw)] overflow-y-auto text-slate-900 shadow-xl backdrop:bg-black/60 dark:text-slate-100'}>
        <div className="flex items-start justify-between gap-4"><h2 id="postit-title" className="break-words min-w-0 text-xl font-semibold">{detail.title}</h2>
          <button type="button" className={field} onClick={() => dialog.current?.close()}>Fechar</button></div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className={primary} disabled={busy || !detail.canAttend} onClick={() => {
            void save(path + '/tasks/' + detail.id + '/attend','POST',{version:detail.version});
            dialog.current?.close();
          }}>Atender tarefa</button>
          {!detail.canAttend && <span className="text-sm">{detail.stage === 'Feito' ? 'Tarefa concluída.' : 'Você já está atendendo esta tarefa.'}</span>}
        </div>
        <dl className="my-5 grid gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-2 dark:bg-slate-800">
          <div><dt className="font-semibold">Coluna</dt><dd>{detail.stage}</dd></div>
          <div><dt className="font-semibold">Descrição</dt><dd className="whitespace-pre-wrap break-words">{detail.description || 'Sem descrição'}</dd></div>
          <div><dt className="font-semibold">Responsáveis</dt><dd>{detail.assigneeIds.map(id => board.staff.find(p => p.id === id)?.name || 'Responsável indisponível').join(', ') || 'Sem responsável'}</dd></div>
          <div><dt className="font-semibold">Prazo</dt><dd>{detail.dueDate?.split('-').reverse().join('/') || 'Sem prazo'}</dd></div>
        </dl>
        <h3 className="mt-4 font-semibold">Anexos</h3>
        {board.files.some(f => f.taskId === detail.id) ? <ul className="mt-2 grid gap-3">{board.files.filter(f => f.taskId === detail.id).map(f => {
          const url = '/api/projects' + path + '/tasks/' + detail.id + '/files/' + f.id;
          return <li key={f.id} className="overflow-hidden rounded-lg border border-slate-300/50">
            {f.preview?.startsWith('image/') && <img loading="lazy" src={url + '?preview=1'} alt={f.name} className="max-h-64 w-full bg-slate-100 object-contain dark:bg-slate-800"/>}
            {(f.preview === 'text/plain' || f.preview === 'application/pdf') && <iframe loading="lazy" title={'Prévia de ' + f.name} src={url + '?preview=1'} className="h-64 w-full bg-white"/>}
            <div className="flex items-center justify-between gap-3 p-3 text-sm"><div className="min-w-0"><strong className="break-all">{f.name}</strong>
              <p>{Math.ceil(f.size / 1024)} KiB{!f.preview && ' · Prévia indisponível'}</p></div><a className="underline" download={f.name} href={url}>Baixar</a></div>
          </li>;
        })}</ul> : <p className="text-sm">Sem anexos</p>}
      <div className="mt-4 space-y-2">
              <select aria-label={'Mover ' + detail.title} value={detail.stage} disabled={busy} className="w-full rounded border border-black/20 bg-white px-2 py-1.5 text-sm text-slate-900 [color-scheme:light]" onChange={e => { move(detail, e.target.value); dialog.current?.close(); }}>
                {board.columns.map(c => <option key={c}>{c}</option>)}
              </select>
              <div className="flex items-center gap-2">
                <button disabled={busy} className="mr-auto inline-flex items-center gap-1 text-sm" onClick={() => { setAdding(false); setEditing(detail); dialog.current?.close(); }}><Pencil size={14}/>Editar</button>
                <button aria-label={'Subir ' + detail.title} disabled={busy || detailOrder === 0} className="p-1 disabled:opacity-30" onClick={() => { move(detail, detail.stage, detailColumn[detailOrder - 1].id); dialog.current?.close(); }}><ArrowUp size={16}/></button>
                <button aria-label={'Descer ' + detail.title} disabled={busy || detailOrder === detailColumn.length - 1} className="p-1 disabled:opacity-30" onClick={() => { move(detail, detail.stage, detailColumn[detailOrder + 2]?.id || null); dialog.current?.close(); }}><ArrowDown size={16}/></button>
              </div>
        </div>
        <div className="mt-5"><Comments path={path + '/tasks/' + detail.id + '/comments'} onPublish={() => {
          void request(path).then(setBoard).catch(e => setError(e.message));
        }}/></div>
      </dialog>}
    </>}
  </>;
}
