import { useNavigate } from 'react-router-dom';
import { BookOpen, Check, CircleHelp, Eye, Flag, Lightbulb, Pencil, ListChecks, SendHorizontal, Undo2 } from 'lucide-react';
import HueAvatar from '../../components/ui/HueAvatar';
import { useTooltip } from '../../components/ui/Tooltip';
import { assignments as t, formatDateTime, review as rv } from '../../i18n/he';
import styles from './progressGrid.module.css';

// The teacher's progress grid (29.12, replaces the tall text cells): one row per student, one equal-height
// pastel chip per question. The chip's colour and centre icon say the state; small badges say hints / final
// answer / solution / the student's own report. The words live in the tooltip (and the accessible name).
// Submission is ONE action for the whole assignment (Yoav 29.12), so a question chip never says "submitted":
// it shows the student's own mark (solved / wants to ask / gave up), else whether they started writing.
// Whether the whole assignment was submitted shows once per student, in the summary column.
const stateIcon = { solved: Check, struggling: CircleHelp, gave_up: Flag, answered: Check, draft: Pencil, none: null };

function Tip({ label, children, as: Tag = 'span', ...rest }) {
  const { triggerProps, node } = useTooltip(label, { rest });
  return <Tag {...rest} {...triggerProps}>{children}{node}</Tag>;
}

// the chip's main state: the student's mark first; without one, did they write anything (answer modes only)
export function chipState(mode, info) {
  if (info.rep && info.rep !== 'none') return info.rep;
  if (mode === 'progress_only') return 'none';
  if (info.st === 'submitted') return 'answered';
  return info.st === 'draft' ? 'draft' : 'none';
}

// one student × question cell
function Chip({ student, question, index, mode, info, assignmentId }) {
  const navigate = useNavigate();
  const { hints, hintTotal, sawFinal, sawSolution, canReview } = info;
  const L = t.grid.legend;
  const qn = rv.questionN(question.label ?? index + 1);
  const state = chipState(mode, info);
  const Main = stateIcon[state];
  const words = [L[state]];
  if (hints > 0) words.push(t.hintsUsed(hints, hintTotal));
  if (sawFinal) words.push(t.finalSeen);
  if (sawSolution) words.push(t.solutionSeen);
  const label = `${student.full_name} · ${qn}: ${words.join(' · ')}${canReview ? ` · ${t.grid.openReview}` : ''}`;
  const body = (
    <>
      {Main ? <Main size={18} strokeWidth={2.4} aria-hidden="true" className={styles.main} /> : <span className={styles.empty} aria-hidden="true" />}
      {(hints > 0 || sawFinal || sawSolution) && (
        <span className={styles.badges} aria-hidden="true">
          {hints > 0 && <span className={styles.badge} data-kind="hint"><Lightbulb size={12} strokeWidth={2.4} />{hints}</span>}
          {sawFinal && <span className={styles.badge} data-kind="final"><Eye size={12} strokeWidth={2.4} /></span>}
          {sawSolution && <span className={styles.badge} data-kind="solution"><BookOpen size={12} strokeWidth={2.4} /></span>}
        </span>
      )}
    </>
  );
  if (canReview) {
    return (
      <Tip as="button" type="button" label={label} aria-label={`${rv.reviewThis}: ${label}`} className={styles.chip} data-state={state}
        onClick={() => navigate(`/teacher/assignments/${assignmentId}/review?student=${student.id}&q=${index + 1}`)}>{body}</Tip>
    );
  }
  return <Tip label={label} role="img" aria-label={label} tabIndex={0} className={`${styles.chip} ${styles.static}`} data-state={state}>{body}</Tip>;
}

function Legend({ mode }) {
  const L = t.grid.legend;
  const states = mode === 'legacy' ? ['answered', 'draft', 'none']
    : mode === 'progress_only' ? ['solved', 'struggling', 'gave_up', 'none']
      : ['solved', 'struggling', 'gave_up', 'draft', 'none'];
  const extra = mode === 'progress_only' ? [] : [['hint', Lightbulb, L.hints], ['final', Eye, L.final], ['solution', BookOpen, L.solution]];
  return (
    <ul className={styles.legend}>
      <li><span className={styles.sentMark} data-sent="yes"><SendHorizontal size={12} strokeWidth={2.4} aria-hidden="true" /></span>{L.sent}</li>
      {states.map((k) => {
        const I = stateIcon[k];
        return <li key={k}><span className={styles.swatch} data-state={k}>{I ? <I size={12} strokeWidth={2.6} aria-hidden="true" /> : null}</span>{L[k]}</li>;
      })}
      {extra.map(([k, I, w]) => (
        <li key={k}><span className={styles.badge} data-kind={k}><I size={12} strokeWidth={2.4} aria-hidden="true" /></span>{w}</li>
      ))}
    </ul>
  );
}

// The student's name opens that student's answers on the review screen (Yoav 30.12). The small "return for correction"
// button sits beside the submission mark only while it can work: submitted, and checking not started (M22).
function StudentName({ student, assignmentId }) {
  const navigate = useNavigate();
  const inner = (
    <span className={styles.nameInner}>
      <HueAvatar seed={student.id} name={student.full_name} size={26} />
      <span className={styles.nameText}>{student.full_name}</span>
    </span>
  );
  if (!assignmentId) return inner;
  const label = t.grid.openStudent(student.full_name);
  return (
    <Tip as="button" type="button" label={label} aria-label={label} className={styles.nameBtn}
      onClick={() => navigate(`/teacher/assignments/${assignmentId}/review?student=${student.id}`)}>{inner}</Tip>
  );
}

export default function ProgressGrid({ questions, students, mode, assignmentId, answerOf, revealsOf, reportOf, submitted, submittedAtOf = () => null,
  canReopenOf = () => false, onReopen, infoOf = () => ({}), canResubmitOf = () => false, onResubmit }) {
  const cellInfo = (s, x) => {
    const a = answerOf(s.id, x.id);
    const rvl = revealsOf(s.id, x.id);
    return {
      st: !a ? 'none' : a.status, rep: reportOf(s.id, x.id),
      hints: rvl.filter((r) => r.kind === 'hint').length, hintTotal: x.hint_count,
      sawFinal: rvl.some((r) => r.kind === 'answer'), sawSolution: rvl.some((r) => r.kind === 'solution'),
      canReview: Boolean(assignmentId && a && submitted.has(a.id)),
    };
  };
  const doneWord = mode === 'legacy' ? t.grid.answeredWord : t.grid.solvedReported;
  return (
    <div className={styles.wrap}>
      <Legend mode={mode} />
      <div className={styles.scroll}>
        <table className={styles.grid} style={{ '--cols': questions.length }}>
          <thead>
            <tr>
              <th scope="col" className={styles.nameHead}>{t.student}</th>
              <th scope="col" className={styles.sumHead}>
                <Tip label={`${t.grid.sentHead} · ${doneWord}`} className={styles.headIcon}><ListChecks size={15} aria-hidden="true" /><span className="visually-hidden">{`${t.grid.sentHead} · ${doneWord}`}</span></Tip>
              </th>
              {questions.map((x, i) => {
                const qn = rv.questionN(x.label ?? i + 1);
                return (
                  <th key={x.id} scope="col" className={styles.qHead}>
                    <Tip label={x.title ? `${qn} · ${x.title}` : qn} className={styles.qNum}>
                      <span aria-hidden="true">{x.label ?? i + 1}</span><span className="visually-hidden">{qn}</span>
                    </Tip>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {students.map((s, r) => {
              const infos = questions.map((x) => cellInfo(s, x));
              const states = infos.map((c) => chipState(mode, c));
              const done = states.filter((x) => (mode === 'legacy' ? x === 'answered' : x === 'solved')).length;
              const working = states.filter((x) => x !== 'none' && x !== 'solved' && x !== 'answered').length;
              const total = questions.length;
              const sentAt = submittedAtOf(s.id);
              const info = infoOf(s.id);
              const sentWord = sentAt
                ? (info.submittedBy === 'teacher' ? t.grid.sentByTeacher(formatDateTime(sentAt))
                  : info.submittedBy === 'auto' ? t.grid.sentByAuto(formatDateTime(sentAt)) : t.grid.sentAt(formatDateTime(sentAt)))
                : info.reopenedAt ? t.grid.reopenedWaiting(formatDateTime(info.reopenedAt)) : t.grid.notSent;
              return (
                <tr key={s.id} style={{ '--row': r }}>
                  <th scope="row" className={styles.name}>
                    <StudentName student={s} assignmentId={assignmentId} />
                  </th>
                  <td className={styles.sum}>
                    <Tip label={`${sentWord} · ${doneWord}: ${t.grid.doneOf(done, total)}`} className={styles.sumInner}>
                      <span className={styles.sentMark} data-sent={sentAt ? 'yes' : info.reopenedAt ? 'reopened' : 'no'} data-by={sentAt ? info.submittedBy ?? undefined : undefined} aria-hidden="true">
                        {sentAt ? <SendHorizontal size={13} strokeWidth={2.4} /> : info.reopenedAt ? <Undo2 size={12} strokeWidth={2.4} /> : null}
                      </span>
                      <span className={styles.bar} aria-hidden="true">
                        <span className={styles.barDone} style={{ width: total ? `${(done / total) * 100}%` : 0 }} />
                        <span className={styles.barWork} style={{ width: total ? `${(working / total) * 100}%` : 0 }} />
                      </span>
                      <span className={styles.sumNum}>{done}/{total}</span>
                    </Tip>
                    {onReopen && sentAt && canReopenOf(s.id) && (
                      <Tip as="button" type="button" label={t.grid.reopen} aria-label={`${t.grid.reopen}: ${s.full_name}`}
                        className={styles.reopenBtn} onClick={() => onReopen(s)}>
                        <Undo2 size={14} strokeWidth={2.4} aria-hidden="true" />
                      </Tip>
                    )}
                    {onResubmit && !sentAt && canResubmitOf(s.id) && (
                      <Tip as="button" type="button" label={t.grid.resubmit} aria-label={`${t.grid.resubmit}: ${s.full_name}`}
                        className={styles.reopenBtn} data-kind="resubmit" onClick={() => onResubmit(s)}>
                        <SendHorizontal size={14} strokeWidth={2.4} aria-hidden="true" />
                      </Tip>
                    )}
                  </td>
                  {questions.map((x, i) => (
                    <td key={x.id} className={styles.cell}>
                      <Chip student={s} question={x} index={i} mode={mode} info={infos[i]} assignmentId={assignmentId} />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
