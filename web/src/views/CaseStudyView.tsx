import { useMemo, useState } from 'react';
import { Marked } from 'marked';
import type { CampaignListItem } from '@mile-proof/core';
import { DEFAULT_TEMPLATE } from '@mile-proof/core/caseStudy';
import { ApiError, type ApiClient } from '../api/client.ts';
import { flag, track } from '../analytics.ts';
import { fmt } from '../format.ts';
import { href, usePoll } from '../hooks.ts';
import { Button } from '../components/ui.tsx';

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot', "'": '#39' }[c]};`);
// Templates are edited by ops, so raw HTML in them is shown as text, never run.
const md = new Marked({ gfm: true, renderer: { html: ({ text }) => escapeHtml(text) } });

export function CaseStudyView({ client, campaigns, campaignId }: { client: ApiClient; campaigns: CampaignListItem[]; campaignId: string | null }) {
  const id = campaignId ?? campaigns[0]?.id ?? '';
  const meta = campaigns.find((c) => c.id === id);
  const latest = usePoll(() => client.latestCaseStudy(id), [id, client]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editor = flag('case-study-editor');
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const html = useMemo(() => (latest.data ? (md.parse(latest.data.markdown) as string) : ''), [latest.data]);

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const cs = await client.generateCaseStudy(id, editor ? template : undefined);
      track('case_study_generated', { campaign_id: id, version: cs.version, custom_template: editor && template !== DEFAULT_TEMPLATE });
      await latest.reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="no-print space-y-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Case studies</h1>
          <p className="mt-1 text-sm text-muted">Each version freezes the numbers, so what a brand was sent never changes.</p>
        </div>
        <nav aria-label="Campaign" className="space-y-1.5">
          {campaigns.map((c) => (
            <a key={c.id} href={href({ page: 'case', id: c.id })} aria-current={c.id === id ? 'page' : undefined} className={`block rounded-xl border px-3 py-2 text-sm ${c.id === id ? 'border-ink bg-white' : 'border-line hover:border-ink/40'}`}>
              <span className="block font-medium">{c.brand}</span>
              <span className="block text-xs text-muted">
                {c.name} · {c.state}
              </span>
            </a>
          ))}
        </nav>
        <div className="flex flex-wrap gap-2">
          <Button onClick={generate} disabled={busy || !meta}>
            {busy ? 'Generating…' : latest.data ? 'Generate new version' : 'Generate'}
          </Button>
          {latest.data && (
            <Button
              variant="secondary"
              onClick={() => {
                track('case_study_printed', { campaign_id: id, version: latest.data!.version });
                window.print();
              }}
            >
              Print or save PDF
            </Button>
          )}
        </div>
        {meta?.state === 'live' && <p className="text-xs text-muted">This campaign is still running. A version now is a mid-flight report.</p>}
        {error && (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        )}
        {editor && (
          <label className="block text-xs font-medium">
            Template
            <textarea value={template} onChange={(e) => setTemplate(e.target.value)} rows={14} spellCheck={false} className="mt-1 w-full rounded-lg border border-line bg-white p-2 font-mono text-[11px] leading-relaxed" />
            <span className="mt-1 block font-normal text-muted">Use {'{{field}}'} tokens. An unknown field is refused, never left blank.</span>
          </label>
        )}
      </aside>

      <article className="print-sheet rounded-2xl border border-line bg-white p-6 sm:p-10">
        {latest.data ? (
          <>
            <p className="no-print mb-6 text-xs text-muted">
              Version {latest.data.version} · generated {fmt.dateTime(latest.data.generatedAt)} Pacific
            </p>
            <div className="prose-cs max-w-2xl" dangerouslySetInnerHTML={{ __html: html }} />
          </>
        ) : latest.data === null ? (
          <p className="text-muted">No case study for this campaign yet. Generate one to freeze today's numbers.</p>
        ) : (
          <p className="text-muted">Loading…</p>
        )}
      </article>
    </div>
  );
}
