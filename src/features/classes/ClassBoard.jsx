import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Select from '../../components/ui/Select';
import LessonPicker from './LessonPicker';
import { Bell, BellOff, BookOpen, ClipboardList, Copy, Link2, Lock, MessageCircle, MessageCircleOff, MessagesSquare, Pencil, Pin, PinOff, Plus, Trash2, UserRound, X } from 'lucide-react';
import Button from '../../components/ui/Button';
import IconButton from '../../components/ui/IconButton';
import ActionMenu from '../../components/ui/ActionMenu';
import Badge from '../../components/ui/Badge';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import SegmentedControl from '../../components/ui/SegmentedControl';
import MarkdownField from '../../components/markdown/MarkdownField';
import RichText from '../../components/markdown/RichText';
import { useTooltip } from '../../components/ui/Tooltip';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useAsync } from '../../lib/useAsync';
import {
  addComment, createPost, createPostMulti, notifyClassPost, deleteComment, deletePost, deletePostGroup, fetchTeacherClasses, listComments, listPosts,
  postGroupClasses, setPostFlags, updatePost, updatePostGroup,
} from './classesApi';
import { isNewPost, markSeen, readSeen } from './classOverview';
import { board as t, errors, formatDate } from '../../i18n/he';
import styles from '../content/content.module.css';
import { forClass, useLiveRefresh } from '../../lib/live';

const MODES = ['off', 'open', 'locked'];
const MODE_ICON = { off: MessageCircleOff, open: MessageCircle, locked: Lock };
const EMPTY = { body: '', pinned: false, commentsMode: 'off', lessonId: '', assignmentId: '', notify: false };
const MAX_CLASSES = 15;

// A refusal that names the class it happened in (multi-class post/edit) says which class.
function reasonText(data, classes) {
  const msg = t.errors[data?.reason] ?? errors.generic;
  const name = data?.class_id && classes?.find((c) => c.id === data.class_id)?.title;
  return name ? `${name}: ${msg}` : msg;
}

// The teacher's other classes as toggle chips. A class of another course can't take a lesson/assignment link.
function ClassChips({ classes, currentCourse, chosen, linked, onToggle }) {
  if (!classes.length) return <p className={styles.muted}>{t.noOtherClasses}</p>;
  const full = chosen.length >= MAX_CLASSES - 1;
  return (
    <div className={styles.classPick}>
      <span className={styles.classPickLabel}>{t.alsoIn}</span>
      <div className={styles.classChips}>
        {classes.map((c) => {
          const on = chosen.includes(c.id);
          const blocked = linked && c.course_id !== currentCourse;
          return (
            <button key={c.id} type="button" className={styles.classChip} aria-pressed={on && !blocked}
              disabled={blocked || (full && !on)} title={blocked ? t.otherCourse : c.kind === 'personal' ? t.privateStudent : undefined} onClick={() => onToggle(c.id)}>
              {c.kind === 'personal' && <UserRound size={13} aria-hidden="true" />}{c.title}
            </button>
          );
        })}
      </div>
      {full && <p className={styles.muted}>{t.maxClasses}</p>}
    </div>
  );
}

// Comments mode as ONE icon (its look shows the current mode) that opens a short single-choice menu.
function ModeMenu({ value, onChange }) {
  return (
    <ActionMenu icon={MODE_ICON[value]} label={t.commentsModeNow(t.modes[value])}
      items={MODES.map((m) => ({ label: t.modes[m], icon: MODE_ICON[m], checked: m === value, onSelect: () => onChange(m) }))} />
  );
}

// classes: the teacher's OTHER classes (creating only) → the post can go to several classes at once.
// scope: { count, names, value, onChange } when editing a post that was published to several classes.
function PostForm({ initial = EMPTY, linkables, submitLabel, busy, error, onSubmit, onCancel, classes = null, currentCourse = null, scope = null, canNotify = false }) {
  const [f, setF] = useState(initial);
  const [links, setLinks] = useState(Boolean(initial.lessonId || initial.assignmentId));
  const [multi, setMulti] = useState(false);
  const [extra, setExtra] = useState([]);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  const linked = Boolean(f.lessonId || f.assignmentId);
  const chosen = multi && classes
    ? extra.filter((id) => !(linked && classes.find((c) => c.id === id)?.course_id !== currentCourse)) : [];
  const toggle = (id) => setExtra((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  return (
    <form className={`${styles.postCard} motion-pop-in`} onSubmit={(e) => { e.preventDefault(); onSubmit(f, chosen); }}>
      <MarkdownField variant="compact" autoGrow label={t.body} rows={3} maxLength={4000} value={f.body} onChange={set('body')} />
      {links && (
        <div className={styles.postFormRow}>
          <LessonPicker label={t.linkLesson} value={f.lessonId} lessons={linkables?.lessons ?? []} topics={linkables?.topics ?? []}
            statusMap={linkables?.statusMap ?? null} onChange={(id) => setF((p) => ({ ...p, lessonId: id }))} />
          <Select label={t.linkAssignment} placeholder={t.noLink} value={f.assignmentId} onChange={set('assignmentId')}
            options={(linkables?.assignments ?? []).map((a) => ({ value: a.id, label: a.title }))} />
        </div>
      )}
      {multi && classes && <ClassChips classes={classes} currentCourse={currentCourse} chosen={chosen} linked={linked} onToggle={toggle} />}
      {scope && (
        <div className={styles.classPick}>
          <p className={styles.muted}>{t.sharedIn(scope.names)}</p>
          <SegmentedControl label={t.scopeLabel} value={scope.value} onChange={scope.onChange}
            options={[{ value: 'all', label: t.scopeAll(scope.count) }, { value: 'one', label: t.scopeOne }]} />
        </div>
      )}
      {error && <p className={styles.errorNote} role="alert">{error}</p>}
      <div className={styles.postActions}>
        <Button type="submit" loading={busy} disabled={!f.body.trim()}>{chosen.length ? t.publishIn(chosen.length + 1) : submitLabel}</Button>
        <IconButton icon={f.pinned ? PinOff : Pin} label={f.pinned ? t.unpin : t.pin} aria-pressed={f.pinned}
          variant={f.pinned ? 'secondary' : 'ghost'} onClick={() => setF((p) => ({ ...p, pinned: !p.pinned }))} />
        <ModeMenu value={f.commentsMode} onChange={(m) => setF((p) => ({ ...p, commentsMode: m }))} />
        <IconButton icon={Link2} label={t.attachLinks} aria-pressed={links} variant={links ? 'secondary' : 'ghost'} onClick={() => setLinks((v) => !v)} />
        {canNotify && (
          <IconButton icon={f.notify ? Bell : BellOff} label={f.notify ? t.notifyOn : t.notifyOff} aria-pressed={f.notify}
            variant={f.notify ? 'secondary' : 'ghost'} onClick={() => setF((p) => ({ ...p, notify: !p.notify }))} />
        )}
        {classes && (
          <IconButton icon={Copy} label={t.moreClasses} aria-pressed={multi} variant={multi ? 'secondary' : 'ghost'} onClick={() => setMulti((v) => !v)} />
        )}
        {onCancel && <IconButton icon={X} label={t.cancel} onClick={onCancel} className={styles.pushEnd} />}
      </div>
    </form>
  );
}

function Comments({ post, isTeacher, onCount }) {
  const list = useAsync(() => listComments(post.id), [post.id]);
  useLiveRefresh(['board'], list.reload); // live updates (M20): open comments follow new ones
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canWrite = isTeacher ? post.comments_mode !== 'off' : post.comments_mode === 'open';

  async function send(e) {
    e.preventDefault();
    setBusy(true); setError('');
    const { data, error: err } = await addComment(post.id, text);
    setBusy(false);
    if (err) { setError(errors.generic); return; }
    if (!data?.ok) { setError(t.errors[data?.reason] ?? errors.generic); return; }
    setText(''); await list.reload(); onCount();
  }
  async function remove(id) {
    const { error: err } = await deleteComment(id);
    if (err) { setError(errors.generic); return; }
    await list.reload(); onCount();
  }

  if (list.status === 'loading') return <LoadingState />;
  if (list.status === 'error') return <ErrorState message={errors.generic} onRetry={list.reload} />;
  return (
    <div>
      <ul className={`${styles.commentList} motion-stagger`}>
        {list.data.map((c) => (
          <li key={c.id} className={styles.commentItem}>
            <strong>{c.author_name}</strong>
            <RichText className={styles.commentBody} stamp={c.created_at}>{c.body}</RichText>
            {c.can_delete && <IconButton icon={Trash2} label={`${t.deleteComment}: ${c.author_name}`} onClick={() => remove(c.id)} />}
          </li>
        ))}
      </ul>
      {!canWrite && <p className={styles.muted}>{post.comments_mode === 'locked' ? t.commentsLocked : t.commentsOff}</p>}
      {canWrite && (
        <form className={styles.inlineForm} onSubmit={send}>
          <div className={styles.commentField}>
            <MarkdownField variant="compact" autoGrow rows={2} maxLength={1000} value={text} aria-label={t.addComment} placeholder={t.addComment}
              onChange={(e) => setText(e.target.value)} />
          </div>
          <Button type="submit" variant="outline" loading={busy} disabled={!text.trim()}>{t.sendComment}</Button>
        </form>
      )}
      {error && <p className={styles.errorNote} role="alert">{error}</p>}
    </div>
  );
}

// Comment toggle: an icon and the count; the words live in the tooltip / accessible name.
function CommentsToggle({ post, open, onToggle }) {
  const label = `${open ? t.hideComments : t.showComments} · ${t.comments(post.comment_count)}`;
  const tip = useTooltip(label, { rest: { onClick: onToggle } }); // the tooltip chains its own handlers onto ours
  return (
    <button type="button" className={styles.countBtn} aria-label={label} aria-expanded={open} {...tip.triggerProps}>
      <MessagesSquare size={18} aria-hidden="true" /><span aria-hidden="true">{post.comment_count}</span>{tip.node}
    </button>
  );
}

function PostCard({ post, isNew, isTeacher, linkables, lessonHref, assignmentHref, onChanged, onError }) {
  const [editing, setEditing] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [group, setGroup] = useState(null); // { group_id, classes:[{class_id,title}] } when published to several classes
  const [scope, setScope] = useState('all');
  const shared = group?.group_id && group.classes.length > 1;

  // Which classes hold a copy of this post: asked only when the teacher edits or deletes it.
  async function loadGroup() {
    const { data, error: err } = await postGroupClasses(post.id);
    const g = err ? null : data;
    setGroup(g); setScope('all');
    return g;
  }
  async function startEdit() { setBusy(true); await loadGroup(); setBusy(false); setEditing(true); }
  async function startDelete() { setBusy(true); await loadGroup(); setBusy(false); setConfirmDel(true); }

  async function save(f) {
    setBusy(true); setError('');
    const all = shared && scope === 'all';
    const { data, error: err } = all ? await updatePostGroup(group.group_id, f) : await updatePost(post.id, f);
    setBusy(false);
    if (err) { setError(errors.generic); return; }
    if (!data?.ok) { setError(reasonText(data, group?.classes.map((c) => ({ id: c.class_id, title: c.title })))); return; }
    setEditing(false); onChanged();
  }
  async function flags(pinned, mode) {
    const { error: err } = await setPostFlags(post.id, pinned, mode);
    if (err) onError(); else onChanged();
  }
  async function remove() {
    setBusy(true);
    const { error: err } = shared && scope === 'all' ? await deletePostGroup(group.group_id) : await deletePost(post.id);
    setBusy(false); setConfirmDel(false);
    if (err) onError(); else onChanged();
  }

  if (editing) {
    return (
      <li>
        <PostForm initial={{ body: post.body, pinned: post.pinned, commentsMode: post.comments_mode,
          lessonId: post.lesson?.id ?? '', assignmentId: post.assignment?.id ?? '' }}
        linkables={linkables} submitLabel={t.saveEdit} busy={busy} error={error} onSubmit={save} onCancel={() => setEditing(false)}
        scope={shared ? { count: group.classes.length, names: group.classes.filter((c) => c.post_id !== post.id).map((c) => c.title).join(', '), value: scope, onChange: setScope } : null} />
      </li>
    );
  }
  const showToggle = post.comments_mode !== 'off' || post.comment_count > 0 || isTeacher;
  return (
    <li className={`${styles.postCard} ${post.pinned ? styles.postPinned : ''}`}>
      <div className={styles.postHead}>
        <div className={styles.postMeta}>
          {post.pinned && <Pin size={14} aria-label={t.pinned} className={styles.pinIcon} />}
          {isNew && <Badge tone="sky">{t.isNew}</Badge>}
          <strong className={styles.postAuthor}>{post.author_name}</strong><span>{formatDate(post.created_at)}</span>
          {post.edited_at && <span>({t.edited})</span>}
        </div>
        {isTeacher && (
          <div className={styles.postTools}>
            <IconButton icon={post.pinned ? PinOff : Pin} label={post.pinned ? t.unpin : t.pin} onClick={() => flags(!post.pinned, post.comments_mode)} />
            <ModeMenu value={post.comments_mode} onChange={(m) => flags(post.pinned, m)} />
            <IconButton icon={Pencil} label={t.edit} disabled={busy} onClick={startEdit} />
            <IconButton icon={Trash2} label={t.remove} disabled={busy} onClick={startDelete} />
          </div>
        )}
      </div>
      <RichText className={styles.postBody} stamp={post.edited_at ?? post.created_at}>{post.body}</RichText>
      {(post.lesson || post.assignment || showToggle) && (
        <div className={styles.postFootQuiet}>
          {post.lesson && <Link className={styles.postLink} to={lessonHref(post.lesson.id)}><BookOpen size={14} aria-label={t.lessonLabel} /> {post.lesson.title}</Link>}
          {post.assignment && <Link className={styles.postLink} to={assignmentHref(post.assignment.id)}><ClipboardList size={14} aria-label={t.assignmentLabel} /> {post.assignment.title}</Link>}
          {showToggle && <CommentsToggle post={post} open={showComments} onToggle={() => setShowComments((s) => !s)} />}
        </div>
      )}
      {showComments && <Comments post={post} isTeacher={isTeacher} onCount={onChanged} />}
      <ConfirmDialog open={confirmDel} danger busy={busy} title={t.deletePostTitle}
        body={shared ? t.deleteGroupBody(group.classes.length) : t.deletePostBody}
        confirmLabel={t.deletePostConfirm} onCancel={() => setConfirmDel(false)} onConfirm={remove}>
        {shared && (
          <SegmentedControl label={t.scopeLabel} value={scope} onChange={setScope}
            options={[{ value: 'all', label: t.scopeAll(group.classes.length) }, { value: 'one', label: t.scopeOne }]} />
        )}
      </ConfirmDialog>
    </li>
  );
}

// One class board. The database decides what the caller may see; isTeacher only chooses which controls to draw.
// Students get a "new" marker on posts published since their last visit to this board (kept in this browser).
export default function ClassBoard({ classId, isTeacher = false, linkables = null, lessonHref, assignmentHref, startCreating = false }) {
  const posts = useAsync(() => listPosts(classId), [classId]);
  useLiveRefresh(['board'], posts.reload, { filter: forClass(classId) }); // live updates (M20)
  const [creating, setCreating] = useState(startCreating);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [seen] = useState(() => (isTeacher ? null : readSeen(classId)));
  // the teacher's classes, for "publish in more classes" (loaded once the form opens)
  const [mine, setMine] = useState(null);
  useEffect(() => {
    if (!isTeacher || !creating || mine) return undefined;
    let live = true;
    fetchTeacherClasses().then(({ data, error: err }) => { if (live && !err) setMine(data ?? []); });
    return () => { live = false; };
  }, [isTeacher, creating, mine]);
  const currentCourse = mine?.find((c) => c.id === classId)?.course_id ?? null;
  const others = mine ? mine.filter((c) => c.id !== classId) : null;
  useEffect(() => { if (!isTeacher && posts.status === 'ready') markSeen(classId); }, [isTeacher, classId, posts.status]);

  async function publish(f, extra = []) {
    setBusy(true); setError(''); setNotice('');
    const { data, error: err } = extra.length
      ? await createPostMulti([classId, ...extra], f) : await createPost(classId, f);
    setBusy(false);
    if (err) { setError(errors.generic); return; }
    if (!data?.ok) { setError(reasonText(data, mine)); return; }
    setCreating(false);
    await posts.reload();
    if (f.notify && !(await notifyStudents(data, extra.length > 0))) setNotice(t.notifyFailed);
  }

  // C5: one notification per student in each class the post went to. A multi-class post returns only its group,
  // so its copies are found from the newest post here (which must belong to that group).
  async function notifyStudents(created, multi) {
    let ids = created.id ? [created.id] : [];
    if (multi) {
      const list = (await listPosts(classId)).data ?? [];
      const newest = [...list].sort((x, y) => (x.created_at < y.created_at ? 1 : -1))[0];
      if (!newest) return false;
      const { data: g, error: gErr } = await postGroupClasses(newest.id);
      if (gErr || !g || g.group_id !== created.group_id) return false;
      ids = (g.classes ?? []).map((c) => c.post_id);
    }
    if (!ids.length) return false;
    const res = await Promise.all(ids.map((id) => notifyClassPost(id)));
    return res.every((r) => !r.error && r.data?.ok);
  }

  if (posts.status === 'loading') return <LoadingState />;
  if (posts.status === 'error') return <ErrorState message={errors.generic} onRetry={posts.reload} />;
  return (
    <div>
      {isTeacher && (
        <div className={styles.boardHead}>
          {creating
            ? <PostForm linkables={linkables} submitLabel={t.publish} busy={busy} error={error} onSubmit={publish} onCancel={() => setCreating(false)}
              classes={others} currentCourse={currentCourse} canNotify />
            : <IconButton icon={Plus} variant="primary" label={t.newPost} onClick={() => setCreating(true)} />}
        </div>
      )}
      {notice && <p className={styles.errorNote} role="alert">{notice}</p>}
      {posts.data.length === 0
        ? <EmptyState title={t.empty} />
        : (
          <ul className={`${styles.postList} motion-stagger`}>
            {posts.data.map((p) => (
              <PostCard key={p.id} post={p} isNew={isNewPost(p, seen)} isTeacher={isTeacher} linkables={linkables} lessonHref={lessonHref}
                assignmentHref={assignmentHref} onChanged={posts.reload} onError={() => setError(errors.generic)} />
            ))}
          </ul>
        )}
      {!creating && error && <p className={styles.errorNote} role="alert">{error}</p>}
    </div>
  );
}
