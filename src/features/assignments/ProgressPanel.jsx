import { useNavigate } from 'react-router-dom';
import { CheckCircle2, CircleDashed, CircleHelp, Eye, Flag, Lightbulb, Pencil } from 'lucide-react';
import { flagged, panelMode } from './progressModel';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { fetchProgress } from './assignmentsApi';
import { useAsync } from '../../lib/useAsync';
import { assignmentLabels as AL, assignments as t, errors, review as rv } from '../../i18n/he';
import styles from './assignments.module.css';

const icon = { none: CircleDashed, draft: Pencil, submitted: CheckCircle2 };
const reportIcon = { none: CircleDashed, solved: CheckCircle2, struggling: CircleHelp, gave_up: Flag };

function FlagGroup({ title, Icon, kind, items }) {
  if (items.length === 0) return null;
  return (
    <div className={styles.flagGroup} data-report={kind}>
      <h4 className={styles.flagTitle}><Icon size={14} aria-hidden="true" />{title}</h4>
      <ul className={styles.diffList}>
        {items.slice(0, 5).map((x) => (
          <li key={x.id}><strong>{rv.questionN(x.index)}</strong> <span className={styles.muted}>{x.title}</span>
            <span className={styles.diffNums}>{t.flagCount(x.names.length)}: {x.names.join(', ')}</span></li>
        ))}
      </ul>
      {items.length > 5 && <p className={styles.muted}>{t.moreQuestions(items.length - 5)}</p>}
    </div>
  );
}

// Compact overview + navigation only (UX fix 1, decision 72).
// Reading answers, reviewing and feedback happen on the review screen, reached
// only through "בדיקות" (queue) or a direct cell shortcut here — no generic,
// param-less review-screen entry point (decision 75; step 0 of Phase 5).
export default function ProgressPanel({ questions, students, assignmentId, assignment }) {
  const mode = panelMode(assignment);
  const navigate = useNavigate();
  const aqIds = questions.map((q) => q.id);
  const q = useAsync(() => fetchProgress(aqIds), [aqIds.join(',')]);

  if (q.status === 'loading') return <section className={styles.panel}><LoadingState /></section>;
  if (q.status === 'error') return <section className={styles.panel}><ErrorState message={errors.generic} onRetry={q.reload} /></section>;

  const { answers, reveals, submittedAnswerIds } = q.data;
  const reports = q.data.reports ?? [];
  const flags = mode === 'legacy' || mode === 'minimal' ? { ask: [], gaveUp: [] } : flagged(questions, students, reports);
  const reportOf = (sid, aqId) => reports.find((r) => r.student_id === sid && r.assignment_question_id === aqId)?.state ?? 'none';
  const submitted = new Set(submittedAnswerIds);
  const answerOf = (sid, aqId) => answers.find((a) => a.student_id === sid && a.assignment_question_id === aqId);
  const revealsOf = (sid, aqId) => reveals.filter((r) => r.student_id === sid && r.assignment_question_id === aqId);

  return (
    <section className={styles.panel} aria-labelledby="progress-title">
      <div className={styles.panelHead}>
        <h2 id="progress-title" className={styles.panelTitle}>{t.progress}</h2>
        <span className={styles.headLinks}>
          <button type="button" className={styles.linkBtn} onClick={q.reload}>{t.refresh}</button>
        </span>
      </div>
      {mode === 'minimal' && <p className={styles.muted} role="note">{t.minimalTracking}</p>}
      {mode === 'progress_only' && <p className={styles.muted}>{t.progressOnlyNote}</p>}
      {(mode === 'progress_only' || mode === 'with_answers') && (
        <div className={styles.difficulty} aria-labelledby="diff-title">
          <h3 id="diff-title" className={styles.subTitle}>{t.difficultiesTitle}</h3>
          {flags.ask.length === 0 && flags.gaveUp.length === 0 ? <p className={styles.muted}>{t.difficultiesNone}</p> : (
            <>
              <FlagGroup title={t.askGroup} Icon={CircleHelp} kind="struggling" items={flags.ask} />
              <FlagGroup title={t.gaveUpGroup} Icon={Flag} kind="gave_up" items={flags.gaveUp} />
            </>
          )}
        </div>
      )}
      {mode !== 'minimal' && answers.length === 0 && reveals.length === 0 && reports.length === 0 && <p className={styles.muted}>{t.progressEmpty}</p>}
      {mode !== 'minimal' && (
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t.student}</th>
              {questions.map((x, i) => <th key={x.id} scope="col" title={x.title}>{rv.questionN(x.label ?? i + 1)}</th>)}
            </tr>
          </thead>
          <tbody>
            {students.map((s) => (
              <tr key={s.id}>
                <th scope="row">{s.full_name}</th>
                {questions.map((x, i) => {
                  const a = answerOf(s.id, x.id);
                  const st = !a ? 'none' : a.status;
                  const rvl = revealsOf(s.id, x.id);
                  const hintsUsed = rvl.filter((r) => r.kind === 'hint').length;
                  const sawSolution = rvl.some((r) => r.kind === 'solution');
                  const Icon = icon[st];
                  const rep = reportOf(s.id, x.id);
                  const RIcon = reportIcon[rep];
                  const sawFinal = rvl.some((r) => r.kind === 'answer');
                  const content = (
                    <>
                      {mode === 'progress_only'
                        ? <span className={styles.cellStatus} data-report={rep}><RIcon size={14} aria-hidden="true" />{t.reported[rep]}</span>
                        : <span className={styles.cellStatus}><Icon size={14} aria-hidden="true" />{AL.answerStatus[st]}</span>}
                      {mode === 'with_answers' && rep !== 'none' && <span className={styles.cellMeta} data-report={rep}><RIcon size={12} aria-hidden="true" />{t.reported[rep]}</span>}
                      {sawFinal && <span className={styles.cellMeta}><Eye size={12} aria-hidden="true" />{t.finalSeen}</span>}
                      {hintsUsed > 0 && (
                        <span className={styles.cellMeta}><Lightbulb size={12} aria-hidden="true" />{t.hintsUsed(hintsUsed, x.hint_count)}</span>
                      )}
                      {sawSolution && <span className={styles.cellMeta}><Eye size={12} aria-hidden="true" />{t.solutionSeen}</span>}
                    </>
                  );
                  const canReview = assignmentId && a && submitted.has(a.id);
                  return (
                    <td key={x.id}>
                      {canReview ? (
                        <button type="button" className={styles.cell} data-state={st}
                          onClick={() => navigate(`/teacher/assignments/${assignmentId}/review?student=${s.id}&q=${i + 1}`)}
                          aria-label={`${rv.reviewThis}: ${s.full_name}, ${rv.questionN(x.label ?? i + 1)}`}>
                          {content}
                        </button>
                      ) : (
                        <div className={`${styles.cell} ${styles.cellStatic}`} data-state={st}>{content}</div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
    </section>
  );
}
