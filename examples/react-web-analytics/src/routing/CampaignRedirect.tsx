// Copy to src/routing/CampaignRedirect.tsx in your app.
import { Navigate, useLocation } from 'react-router-dom';

const CAMPAIGN_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'];

// Use only on campaign redirects, never OAuth callbacks or other auth redirects.
export function CampaignRedirect({ to }: { to: string }) {
  const { search } = useLocation();
  const incoming = new URLSearchParams(search);
  const campaign = new URLSearchParams();
  for (const name of CAMPAIGN_PARAMS) {
    const value = incoming.get(name);
    if (value) campaign.set(name, value);
  }
  return <Navigate to={{ pathname: to, search: campaign.toString(), hash: '' }} replace />;
}
