import Link from "next/link";
import { ANSWER_MODULES, ANSWER_DRAFTS, type AnswerModuleId, type AnswerDraftId } from "@/lib/answers-navigation";

export function AnswersNav({ current }: { current: AnswerModuleId | AnswerDraftId }) {
  return <div className="answers-navigation">
    <div className="answers-nav-label">Audits</div>
    <nav className="answers-nav" aria-label="AEO answer readiness audits">
      {Object.entries(ANSWER_MODULES).map(([id, module]) => <Link key={id} href={module.href} aria-current={current === id ? "page" : undefined}>{module.label}</Link>)}
    </nav>
    <div className="answers-nav-label">Drafts</div>
    <nav className="answers-nav" aria-label="AEO answer readiness drafts">
      {Object.entries(ANSWER_DRAFTS).map(([id, module]) => <Link key={id} href={module.href} aria-current={current === id ? "page" : undefined}>{module.label}</Link>)}
    </nav>
  </div>;
}
