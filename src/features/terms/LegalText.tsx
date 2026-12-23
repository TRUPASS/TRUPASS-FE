import { Kv } from '@/shared/ui/Status';
import { COMPANY_LABEL, companyText } from './company';
import type { LegalBlock, LegalDocument } from './documents';

function Block({ block }: { block: LegalBlock }) {
  if ('p' in block) return <p>{block.p}</p>;
  if ('list' in block) {
    return (
      <ul>
        {block.list.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
    );
  }
  const rows =
    'rows' in block
      ? block.rows
      : block.company.map((key) => [COMPANY_LABEL[key], companyText(key)] as const);
  return (
    <div>
      {rows.map(([name, value], i) => (
        <Kv key={name} k={name} line={i > 0}>
          {value}
        </Kv>
      ))}
    </div>
  );
}

/** 약관 글 하나: 판과 시행일, 그 아래 조항. 화면(LegalPage)과 창(LegalDialog)이 함께 쓴다 */
export function LegalText({ doc, heading }: { doc: LegalDocument; heading: 'h2' | 'h3' }) {
  const Heading = heading;
  return (
    <div className="lgl">
      <p className="t-sm c3">{`판 ${doc.version} · 시행일 ${companyText('effectiveDate')}`}</p>
      {doc.sections.map((section) => (
        <section key={section.title}>
          <Heading className="t-h3">{section.title}</Heading>
          {section.blocks.map((block, i) => (
            <Block key={i} block={block} />
          ))}
        </section>
      ))}
    </div>
  );
}
