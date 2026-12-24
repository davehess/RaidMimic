// raidmimic.com/refunds: nothing is sold (the guild lead, 2026-12-24), so this page is one short statement. It keeps its
// address because the footer, the sitemap and the terms link it. Served at raidmimic.com/refunds (the middleware rewrites
// /refunds here) and at wolfpack.quest/raidmimic/refunds.
import { headers } from 'next/headers';
import type { Metadata } from 'next';
import { isRaidmimicHost, raidmimicSeo } from '@/lib/raidmimicHost';
import { CONTACT_EMAIL, CONTACT_HREF, LEGAL_META, legalPaths } from '@/lib/legal';
import { B, LEGAL_LINK, LegalShell, Section } from '../_legal/LegalParts';

export function generateMetadata(): Metadata {
  const { title, description } = LEGAL_META.refunds;
  return {
    title: { absolute: title },
    description,
    ...raidmimicSeo(headers().get('host'), '/refunds'),
    openGraph: { title, description, siteName: 'Raid Mimic', type: 'website' },
    twitter: { card: 'summary' },
  };
}

export default function RaidmimicRefundsPage() {
  const onHost = isRaidmimicHost(headers().get('host'));
  const p = legalPaths(onHost);
  return (
    <LegalShell onHost={onHost} title="Refunds"
      lead="Raid Mimic sells nothing, so there is nothing to bill, cancel or refund.">
      <Section title="Nothing is sold">
        <p>
          <B>We do not charge for anything.</B> If you believe you were charged in our name, email{' '}
          <a href={CONTACT_HREF} className={LEGAL_LINK}>{CONTACT_EMAIL}</a>.
        </p>
        <p>
          More in the <a href={p.terms} className={LEGAL_LINK}>Terms</a> and the <a href={p.privacy} className={LEGAL_LINK}>Privacy policy</a>.
        </p>
      </Section>
    </LegalShell>
  );
}
