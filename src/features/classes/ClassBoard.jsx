import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Select from '../../components/ui/Select';
import LessonPicker from './LessonPicker';
import {
  BookOpen, ClipboardList, Link2, Lock, MessageCircle, MessageCircleOff, MessagesSquare, Pencil, Pin, PinOff, Plus, Trash2, X,
} from 'lucide-react';
import Button from '../../components/ui/Button';
import IconButton from '../../components/ui/IconButton';
import ActionMenu from '../../components/ui/ActionMenu';
import Badge from '../../components/ui/Badge';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import MarkdownField from '../../components/markdown/MarkdownField';
import RichText from '../../components/markdown/RichText';
import { useTooltip } from '../../components/ui/Tooltip';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useAsync } from '../../lib/useAsync';
import {
  addComment, createPost, deleteComment, deletePost, listComments, listPosts, setPostFlags, updatePost,
} from './classesApi';
import { isNewPost, markSeen, readSeen } from './classOverview';
import { board as t, errors, formatDate } from '../../i18n/he';
import styles from '../content/content.module.css';

const MODES = ['off', 'open', 'locked'];
const MODE_ICON = { off: MessageCircleOff, open: MessageCircle, locked: Lock };
const EMPTY = { body: '', pinned: false, commentsMode: 'off', lessonId: '', assignmentId: '' };

// Comments mode as ONE icon (its look shows the current mode) that opens a short single-choice menu.
function ModeMenu({ value, onChange }) {
  return (
    <ActionMenu icon={MODE_ICON[value]} label={t.commentsModeNow(t.modes[value])}
      items={MODES.map((m) => ({ label: t.modes[m], icon: MODE_ICON[m], checked: m === value, onSelect: () => onChange(m) }))} />
  );
}

function PostForm({ initial = EMPTY, linkables, submitLabel, busy, error, onSubmit, onCancel }) {
  const [f, setF] = useState(initial);
  const [links, setLinks] = useState(Boolean(initial.lessonId || initial.assignmentId));
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <form className={styles.postCard} onSubmit={(e) => { e.preventDefault(); onSubmit(f); }}>
      <MarkdownField variant="compact" autoGrow label={t.body} rows={3} maxLength={4000} value={f.body} onChange={set('body')} />
      {links && (
        <div className={styles.postFormRow}>
          <LessonPicker label={t.linkLesson} value={f.lessonId} lessons={linkables?.lessons ?? []} topics={linkables?.topics ?? []}
            statusMap={linkables?.statusMap ?? null} onChange={(id) => setF((p) => ({ ...p, lessonId: id }))} />
          <Select label={t.linkAssignment} placeholder={t.noLink} value={f.assignmentId} onChange={set('assignmentId')}
            options={(linkables?.assignments ?? []).map((a) => ({ value: a.id, label: a.title }))} />
        </div>
      )}
      {error && <p className={styles.errorNote} role="alert">{error}</p>}
      <div className={styles.postActions}>
        <Button type="submit" loading={busy} disabled={!f.body.trim()}>{submitLabel}</Button>
        <IconButton icon={f.pinned ? PinOff : Pin} label={f.pinned ? t.unpin : t.pin} aria-pressed={f.pinned}
          variant={f.pinned ? 'secondary' : 'ghost'} onClick={() => setF((p) => ({ ...p, pinned: !p.pinned }))} />
        <ModeMenu value={f.commentsMode} onChange={(m) => setF((p) => ({ ...p, commentsMode: m }))} />
        <IconButton icon={Link2} label={t.attachLinks} aria-pressed={links} variant={links ? 'secondary' : 'ghost'} onClick={() => setLinks((v) => !v)} />
        {onCancel && <IconButton icon={X} label={t.cancel} onClick={onCancel} className={styles.pushEnd} />}
      </div>
    </form>
  );
}

function Comments({ post, isTeacher, onCount }) {
  const list = useAsync(() => listComments(post.id), [post.id]);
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
      <ul className={styles.commentList}>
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

  async function save(f) {
    setBusy(true); setError('');
    const { data, error: err } = await updatePost(post.id, f);
    setBusy(false);
    if (err) { setError(errors.generic); return; }
    if (!data?.ok) { setError(t.errors[data?.reason] ?? errors.generic); return; }
    setEditing(false); onChanged();
  }
  async function flags(pinned, mode) {
    const { error: err } = await setPostFlags(post.id, pinned, mode);
    if (err) onError(); else onChanged();
  }
  async function remove() {
    setBusy(true);
    const { error: err } = await deletePost(post.id);
    setBusy(false); setConfirmDel(false);
    if (err) onError(); else onChanged();
  }

  if (editing) {
    return (
      <li>
        <PostForm initial={{ body: post.body, pinned: post.pinned, commentsMode: post.comments_mode,
          lessonId: post.lesson?.id ?? '', assignmentId: post.assignment?.id ?? '' }}
        linkables={linkables} submitLabel={t.saveEdit} busy={busy} error={error} onSubmit={save} onCancel={() => setEditing(false)} />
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
            <IconButton icon={Pencil} label={t.edit} onClick={() => setEditing(true)} />
            <IconButton icon={Trash2} label={t.remove} onClick={() => setConfirmDel(true)} />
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
      <ConfirmDialog open={confirmDel} danger busy={busy} title={t.deletePostTitle} body={t.deletePostBody}
        confirmLabel={t.deletePostConfirm} onCancel={() => setConfirmDel(false)} onConfirm={remove} />
    </li>
  );
}

// One class board. The database decides what the caller may see; isTeacher only chooses which controls to draw.
// Students get a "new" marker on posts published since their last visit to this board (kept in this browser).
export default function ClassBoard({ classId, isTeacher = false, linkables = null, lessonHref, assignmentHref, startCreating = false }) {
  const posts = useAsync(() => listPosts(classId), [classId]);
  const [creating, setCreating] = useState(startCreating);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [seen] = useState(() => (isTeacher ? null : readSeen(classId)));
  useEffect(() => { if (!isTeacher && posts.status === 'ready') markSeen(classId); }, [isTeacher, classId, posts.status]);

  async function publish(f) {
    setBusy(true); setError('');
    const { data, error: err } = await createPost(classId, f);
    setBusy(false);
    if (err) { setError(errors.generic); return; }
    if (!data?.ok) { setError(t.errors[data?.reason] ?? errors.generic); return; }
    setCreating(false); await posts.reload();
  }

  if (posts.status === 'loading') return <LoadingState />;
  if (posts.status === 'error') return <ErrorState message={errors.generic} onRetry={posts.reload} />;
  return (
    <div>
      {isTeacher && (
        <div className={styles.boardHead}>
          {creating
            ? <PostForm linkables={linkables} submitLabel={t.publish} busy={busy} error={error} onSubmit={publish} onCancel={() => setCreating(false)} />
            : <IconButton icon={Plus} variant="primary" label={t.newPost} onClick={() => setCreating(true)} />}
        </div>
      )}
      {posts.data.length === 0
        ? <EmptyState title={t.empty} />
        : (
          <ul className={styles.postList}>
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
