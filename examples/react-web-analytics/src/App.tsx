import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { CampaignRedirect } from './routing/CampaignRedirect';

function Landing() {
  const { search } = useLocation();
  const query = new URLSearchParams(search);
  query.set('sort', 'recent');
  return (
    <main>
      <h1>Campaign landing page</h1>
      <p>The URL keeps campaign parameters through the redirect.</p>
      <p><Link to={{ pathname: '/landing', search: query.toString() }}>Change the sort order</Link></p>
      <p><Link to="/">Back home</Link></p>
    </main>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={
        <main>
          <h1>React web analytics</h1>
          <p>Page views, sessions and campaign attribution with React Router.</p>
          <Link to="/go?utm_source=newsletter&utm_medium=email&utm_campaign=launch">Open the campaign link</Link>
        </main>
      } />
      <Route path="/go" element={<CampaignRedirect to="/landing" />} />
      <Route path="/landing" element={<Landing />} />
    </Routes>
  );
}
