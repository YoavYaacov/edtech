import { useId, useLayoutEffect, useRef, useState } from 'react';
import RichText from '../../components/markdown/RichText';
import { Link, useNavigate } from 'react-router-dom';
import { ChartNoAxesColumn, ChevronDown, ClipboardList, ExternalLink, FolderOpen, Link as LinkIcon, Maximize2, Megaphone, Pin, Plus, Upload, UserPlus, Users } from 'lucide-react';
import { FileKindIcon } from './ClassFiles';
import { ACCEPT } from './classFilesApi';
import { useFileViewer } from './FileViewer';
import IconButton from '../../components/ui/IconButton';
import SmartLink from '../../components/media/SmartLink';
import { parseYouTube } from '../../components/media/youtube';
import { InlineVideoContext, VideoChipItem, useInlineVideo } from '../../components/media/InlineVideo';
import { LoadingState } from '../../components/ui/States';
import { AssignmentPill } from './ClassAssignments';
import { classEnv as t } from '../../i18n/he';
import styles from './classPage.module.css';

const PREVIEW = 3;

// One component of the class page. Short preview here; the full component opens on its own screen (✅ Yoav 14.12, 1ב).
export function Card({ icon: Icon, hue, title, count, href, actions, children, loading }) {
  const id = useId();
  return (
    <section data-morph={String(href).split('?')[0].split('/').pop()} className={`hued ${styles.card}`} style={hue != null ? { '--h': hue } : undefined} aria-labelledby={id}>
      <div className={styles.cardHead}>
        <span className={styles.cardIcon} aria-hidden="true"><Icon size={18} /></span>
        <h2 id={id} className={styles.cardTitle}><Link to={href}>{title}</Link></h2>
        {count != null && <span className={styles.count}>{count}</span>}
        <div className={styles.cardActions}>
          {actions}
          <IconButton icon={Maximize2} label={t.open(title)} to={href} />
        </div>
      </div>
      {loading ? <LoadingState /> : children}
    </section>
  );
}

const shortDate = (iso) => new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric' }).format(new Date(iso));

export function AssignmentsCard({ base, rows, loading }) {
  const list = rows?.active ?? [];
  return (
    <Card icon={ClipboardList} hue={185} title={t.cards.assignments} count={list.length || null} href={`${base}/assignments`} loading={loading}>
      {list.length === 0 ? <p className={styles.quiet}>{t.noActive}</p> : (
        <ul className={styles.chips}>
          {list.slice(0, PREVIEW).map((a) => <AssignmentPill key={a.id} a={a} />)}
          {list.length > PREVIEW && <li><Link className={styles.chipMore} to={`${base}/assignments`}>{t.andMore(list.length - PREVIEW)}</Link></li>}
        </ul>
      )}
    </Card>
  );
}

export function BoardCard({ base, posts, loading }) {
  return (
    <Card icon={Megaphone} hue={24} title={t.cards.board} href={`${base}/board`} loading={loading}
      actions={<IconButton icon={Plus} label={t.newPostShort} to={`${base}/board?new=1`} />}>
      {!posts?.length ? <p className={styles.quiet}>{t.noBoard}</p> : (
        <ul className={styles.rows}>
          {posts.map((p) => <PostPreview key={p.id} post={p} />)}
        </ul>
      )}
    </Card>
  );
}

// Two quieter ways to open a long post, for Yoav to pick from (28.12): a = small muted words, b = an arrow icon only
// (its words are in the tooltip). ?board=a / ?board=b switches; the choice is kept in this browser. Remove after his pick.
function boardToggleVariant() {
  try {
    const q = new URLSearchParams(window.location.search).get('board');
    if (q === 'a' || q === 'b') window.localStorage.setItem('board-toggle', q);
    return window.localStorage.getItem('board-toggle') === 'b' ? 'b' : 'a';
  } catch { return 'a'; }
}

// One board post on the card (Yoav 28.12): up to four lines of the post itself, formatted as on the board;
// a longer post fades out at the bottom and "show more" opens the rest right here ("show less" folds it back).
// The pin, the "new" dot and the date sit on the small line under the text.
export function PostPreview({ post: p, isNew = false }) {
  const variant = boardToggleVariant();
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const clip = useRef(null);
  const inner = useRef(null);
  const textId = useId();
  useLayoutEffect(() => {
    const c = clip.current; const i = inner.current;
    if (!c || !i) return undefined;
    const measure = () => {
      const max = parseFloat(getComputedStyle(c).maxHeight);
      if (Number.isFinite(max)) setLong(i.offsetHeight > max + 1);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const ro = new ResizeObserver(measure); ro.observe(i);
    return () => ro.disconnect();
  }, [p.body]);
  return (
    <li className={styles.post}>
      <div ref={clip} id={textId} className={`${styles.postClip} ${open ? styles.postOpen : ''} ${long && !open ? styles.postFade : ''}`}>
        <div ref={inner}><RichText className={styles.postText} stamp={p.edited_at ?? p.created_at}>{p.body ?? p.line}</RichText></div>
      </div>
      <div className={styles.postFoot}>
        {long && (variant === 'b' ? (
          <IconButton icon={ChevronDown} label={open ? t.showLessPost : t.showMorePost} aria-expanded={open} aria-controls={textId}
            className={`${styles.moreIcon} ${open ? styles.flipIcon : ''}`} onClick={() => setOpen((o) => !o)} />
        ) : (
          <button type="button" className={styles.moreText} aria-expanded={open} aria-controls={textId} onClick={() => setOpen((o) => !o)}>
            {open ? t.showLessPost : t.showMorePost}
          </button>
        ))}
        <span className={styles.postMeta}>
          {isNew && <span className={styles.newDot} role="img" aria-label={t.newPostShort} />}
          {p.pinned && <Pin size={14} aria-label={t.pinnedShort} className={styles.pin} />}
          <span className={styles.date}>{shortDate(p.created_at)}</span>
        </span>
      </div>
    </li>
  );
}

export function ProgressCard({ base, href, progress, loading }) {
  const p = progress;
  const pct = (n) => (p.total ? `${(n / p.total) * 100}%` : '0');
  return (
    <Card icon={ChartNoAxesColumn} hue={150} title={t.cards.progress} href={href ?? `${base}/progress`} loading={loading}>
      {!p || p.total === 0 ? <p className={styles.quiet}>{t.noTopics}</p> : (
        <>
          <div className={styles.bar} role="img" aria-label={`${t.progressOf(p.learned, p.total)}, ${t.learning} ${p.learning}`}>
            <span className={styles.barLearned} style={{ width: pct(p.learned) }} />
            <span className={styles.barLearning} style={{ width: pct(p.learning) }} />
          </div>
          <div className={styles.legend} aria-hidden="true">
            <span><i className={styles.dotLearned} />{t.learned} {p.learned}</span>
            <span><i className={styles.dotLearning} />{t.learning} {p.learning}</span>
            <span><i className={styles.dotRest} />{t.notLearned} {p.notLearned}</span>
          </div>
          {p.current.length > 0 && (
            <ul className={styles.chips} aria-label={t.nowLearning}>
              {p.current.slice(0, PREVIEW).map((x) => <li key={x} className={styles.chip}>{x}</li>)}
              {p.current.length > PREVIEW && <li className={styles.chipMore}>{t.andMore(p.current.length - PREVIEW)}</li>}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}

export function StudentsCard({ base, names, loading }) {
  const shown = 8;
  return (
    <Card icon={Users} hue={205} title={t.cards.students} count={names.length || null} href={`${base}/students`} loading={loading}
      actions={<IconButton icon={UserPlus} label={t.addStudent} to={`${base}/students?add=1`} />}>
      {names.length === 0 ? <p className={styles.quiet}>{t.noStudents}</p> : (
        <ul className={styles.chips}>
          {names.slice(0, shown).map((n, i) => <li key={`${n}-${i}`} className={styles.chip}>{n}</li>)}
          {names.length > shown && <li className={styles.chipMore}>{t.andMore(names.length - shown)}</li>}
        </ul>
      )}
    </Card>
  );
}

// Links (C1): the links themselves open straight from the card, in a new tab (a YouTube link's own pill grows into the player, see VideoChipItem). Teachers get an "add" icon.
export function LinksCard({ base, links, loading, canAdd }) {
  const shown = 6;
  const list = links ?? [];
  const player = useInlineVideo();
  return (
    <Card icon={LinkIcon} hue={265} title={t.cards.links} count={list.length || null} href={`${base}/links`} loading={loading}
      actions={canAdd ? <IconButton icon={Plus} label={t.addLink} to={`${base}/links?new=1`} /> : null}>
      {list.length === 0 ? <p className={styles.quiet}>{canAdd ? t.noLinksTeacher : t.noLinks}</p> : (
        <InlineVideoContext.Provider value={player.ctx}>
        <ul ref={player.listRef} className={styles.chips}>
          {list.slice(0, shown).map((l) => (parseYouTube(l.url) ? (
            <VideoChipItem key={l.id} link={l} player={player} chipClassName={`${styles.chip} ${styles.linkChip}`} />
          ) : (
            <li key={l.id}>
              <SmartLink className={`${styles.chip} ${styles.linkChip}`} href={l.url} title={l.title}>
                <ExternalLink size={13} aria-hidden="true" />{l.title}
              </SmartLink>
            </li>
          )))}
          {list.length > shown && <li><Link className={styles.chipMore} to={`${base}/links`}>{t.andMore(list.length - shown)}</Link></li>}
        </ul>
        </InlineVideoContext.Provider>
      )}
    </Card>
  );
}

// Files (C2): the newest few, as pills in the card's colour like the links (Yoav 28.12). A PDF opens in a preview inside the app;
// other files open in a new tab. Teachers get an "upload" icon that opens the files screen.
export function FilesCard({ base, files, loading, canAdd }) {
  const shown = 4;
  const list = files ?? [];
  const navigate = useNavigate();
  const input = useRef(null);
  const viewer = useFileViewer();
  // the upload shortcut opens the file picker right here; the picked files are uploaded on the files screen,
  // where their progress and any problem show
  const picked = (e) => {
    const chosen = [...e.target.files]; e.target.value = '';
    if (chosen.length) navigate(`${base}/files`, { state: { upload: chosen } });
  };
  return (
    <Card icon={FolderOpen} hue={45} title={t.cards.files} count={list.length || null} href={`${base}/files`} loading={loading}
      actions={canAdd ? (
        <>
          <IconButton icon={Upload} label={t.addFile} onClick={() => input.current?.click()} />
          <input ref={input} type="file" multiple accept={ACCEPT} hidden data-testid="card-file-input" onChange={picked} />
        </>
      ) : null}>
      {list.length === 0 ? <p className={styles.quiet}>{canAdd ? t.noFilesTeacher : t.noFiles}</p> : (
        <ul className={styles.chips}>
          {list.slice(0, shown).map((f) => (
            <li key={f.id}>
              <button type="button" className={`${styles.chip} ${styles.linkChip} ${styles.chipButton}`} title={f.title} onClick={() => viewer.open(f)}>
                <FileKindIcon mime={f.mime_type} size={13} plain />{f.title}
              </button>
            </li>
          ))}
          {list.length > shown && <li><Link className={styles.chipMore} to={`${base}/files`}>{t.andMore(list.length - shown)}</Link></li>}
        </ul>
      )}
      {viewer.node}
    </Card>
  );
}
