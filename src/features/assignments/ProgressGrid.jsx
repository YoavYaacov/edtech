import { useNavigate } from 'react-router-dom';
import { BookOpen, Check, CircleHelp, Eye, Flag, Lightbulb, Pencil, ListChecks } from 'lucide-react';
import HueAvatar from '../../components/ui/HueAvatar';
import { useTooltip } from '../../components/ui/Tooltip';
import { assignmentLabels as AL, assignments as t, review as rv } from '../../i18n/he';
import styles from './progressGrid.module.css';

// The teacher's progress grid (29.12, replaces the tall text cells): one row per student, one equal-height
// pastel chip per question. The chip's colour and centre icon say the state; small badges say hints / final
// answer / solution / the student's own report. The words live in the tooltip (and the accessible name).
const mainIcon = { none: null, draft: Pencil, submitted: Check };
const reportIcon = { solved: Check, struggling: CircleHelp, gave_up: Flag };

function Tip({ label, children, as: Tag = 'span', ...rest }) {
  const { triggerProps, node } = useTooltip(label, { rest });
  return <Tag {...rest} {...triggerProps}>{children}{node}</Tag>;
}

// one student × question cell
function Chip({ student, question, index, mode, info, assignmentId }) {
  const navigate = useNavigate();
  const { st, rep, hints, hintTotal, sawFinal, sawSolution, canReview } = info;
  const qn = rv.questionN(question.label ?? index + 1);
  // the main state: the answer status, or (progress only) the student's own report
  const state = mode === 'progress_only' ? rep : st;
  const Main = mode === 'progress_only' ? (rep === 'none' ? null : reportIcon[rep]) : mainIcon[st];
  const Rep = mode === 'with_answers' && rep !== 'none' ? reportIcon[rep] : null;
  const words = [mode === 'progress_only' ? t.reported[rep] : AL.answerStatus[st]];
  if (Rep) words.push(t.reported[rep]);
  if (hints > 0) words.push(t.hintsUsed(hints, hintTotal));
  if (sawFinal) words.push(t.finalSeen);
  if (sawSolution) words.push(t.solutionSeen);
  const label = `${student.full_name} · ${qn}: ${words.join(' · ')}${canReview ? ` · ${t.grid.openReview}` : ''}`;
  const body = (
    <>
      {Main ? <Main size={16} strokeWidth={2.4} aria-hidden="true" className={styles.main} /> : <span className={styles.empty} aria-hidden="true" />}
      {(Rep || hints > 0 || sawFinal || sawSolution) && (
        <span className={styles.badges} aria-hidden="true">
          {Rep && <span className={styles.badge} data-report={rep}><Rep size={11} strokeWidth={2.6} /></span>}
          {hints > 0 && <span className={styles.badge} data-kind="hint"><Lightbulb size={11} strokeWidth={2.4} />{hints}</span>}
          {sawFinal && <span className={styles.badge} data-kind="final"><Eye size={11} strokeWidth={2.4} /></span>}
          {sawSolution && <span className={styles.badge} data-kind="solution"><BookOpen size={11} strokeWidth={2.4} /></span>}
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
  const items = mode === 'progress_only'
    ? [['solved', Check, L.solved], ['struggling', CircleHelp, L.struggling], ['gave_up', Flag, L.gave_up], ['none', null, L.none]]
    : [['submitted', Check, L.submitted], ['draft', Pencil, L.draft], ['none', null, L.none]];
  const reports = mode === 'with_answers' ? [['struggling', CircleHelp, L.struggling], ['gave_up', Flag, L.gave_up]] : [];
  const extra = [['hint', Lightbulb, L.hints], ['final', Eye, L.final], ['solution', BookOpen, L.solution]];
  return (
    <ul className={styles.legend}>
      {items.map(([k, I, w]) => (
        <li key={k}><span className={styles.swatch} data-state={k}>{I ? <I size={11} strokeWidth={2.6} aria-hidden="true" /> : null}</span>{w}</li>
      ))}
      {reports.map(([k, I, w]) => (
        <li key={k}><span className={styles.badge} data-report={k}><I size={11} strokeWidth={2.6} aria-hidden="true" /></span>{w}</li>
      ))}
      {extra.map(([k, I, w]) => (
        <li key={k}><span className={styles.badge} data-kind={k}><I size={11} strokeWidth={2.4} aria-hidden="true" /></span>{w}</li>
      ))}
    </ul>
  );
}

export default function ProgressGrid({ questions, students, mode, assignmentId, answerOf, revealsOf, reportOf, submitted }) {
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
  const doneWord = mode === 'progress_only' ? t.grid.solvedReported : t.grid.done;
  return (
    <div className={styles.wrap}>
      <Legend mode={mode} />
      <div className={styles.scroll}>
        <table className={styles.grid} style={{ '--cols': questions.length }}>
          <thead>
            <tr>
              <th scope="col" className={styles.nameHead}>{t.student}</th>
              <th scope="col" className={styles.sumHead}>
                <Tip label={doneWord} className={styles.headIcon}><ListChecks size={15} aria-hidden="true" /><span className="visually-hidden">{doneWord}</span></Tip>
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
              const done = infos.filter((c) => (mode === 'progress_only' ? c.rep === 'solved' : c.st === 'submitted')).length;
              const working = mode === 'progress_only' ? infos.filter((c) => c.rep !== 'none' && c.rep !== 'solved').length : infos.filter((c) => c.st === 'draft').length;
              const total = questions.length;
              return (
                <tr key={s.id} style={{ '--row': r }}>
                  <th scope="row" className={styles.name}>
                    <span className={styles.nameInner}>
                      <HueAvatar seed={s.id} name={s.full_name} size={26} />
                      <span className={styles.nameText}>{s.full_name}</span>
                    </span>
                  </th>
                  <td className={styles.sum}>
                    <Tip label={`${doneWord}: ${t.grid.doneOf(done, total)}`} className={styles.sumInner}>
                      <span className={styles.bar} aria-hidden="true">
                        <span className={styles.barDone} style={{ width: total ? `${(done / total) * 100}%` : 0 }} />
                        <span className={styles.barWork} style={{ width: total ? `${(working / total) * 100}%` : 0 }} />
                      </span>
                      <span className={styles.sumNum}>{done}/{total}</span>
                    </Tip>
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
