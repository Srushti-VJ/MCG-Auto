// Every route found on UAT/Prod: sitemap.xml (20) + nav-only pages (/sebi-details, /investment-adviser).
// Blogs / Projects: not present on either environment (404) -> recorded as N/A in report.
const routes = [
  { name: 'Home', path: '/' },
  { name: 'About Us', path: '/about' },
  { name: 'Vision & Mission', path: '/vision-mission' },
  { name: 'Board & Leadership', path: '/leadership' },
  { name: 'Group Companies', path: '/group-companies' },
  { name: 'Investor Relations', path: '/investor-relations' },
  { name: 'MLD Valuation', path: '/investor-relations/mld-valuation' },
  { name: 'Careers', path: '/careers' },
  { name: 'Contact Us', path: '/contact' },
  { name: 'Fund Management', path: '/fund-management' },
  { name: 'Investment Adviser', path: '/investment-adviser' },
  { name: 'SEBI Details', path: '/sebi-details' },
  { name: 'Vertical - Broking', path: '/verticals/broking' },
  { name: 'Vertical - Algo Trading', path: '/verticals/algo-trading' },
  { name: 'Vertical - HFT Trading', path: '/verticals/hft-trading' },
  { name: 'Vertical - Merchant Banking', path: '/verticals/merchant-banking' },
  { name: 'Vertical - Distribution Services', path: '/verticals/distribution-services' },
  { name: 'Vertical - ETF Precious Metals', path: '/verticals/etf-precious-metals' },
  { name: 'Vertical - Depository Participant', path: '/verticals/depository-participant' },
  { name: 'Privacy Policy', path: '/privacy' },
  { name: 'Terms & Conditions', path: '/terms' },
  { name: 'Accessibility', path: '/accessibility' },
];
const ENV = {
  UAT: process.env.UAT_URL || 'https://uat.marwadichandaranagroup.com',
  PROD: process.env.PROD_URL || 'https://www.marwadichandaranagroup.com',
  CMS_UAT: process.env.CMS_UAT_URL || 'https://cms-uat.marwadichandaranagroup.com',
  CMS_PROD: process.env.CMS_PROD_URL || 'https://cms.marwadichandaranagroup.com',
};
const slug = p => (p === '/' ? 'home' : p.replace(/^\//, '').replace(/\//g, '_'));
module.exports = { routes, ENV, slug };
