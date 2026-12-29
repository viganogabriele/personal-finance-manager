import type { IconName } from '../icon.tsx';

/**
 * The one list of Quadra's sections. The tab bar, the desktop sidebar and the header icons are derived from it, so a
 * new section is added here once (see ridisegno-v2/ARCHITETTURA.md → Registro delle sezioni).
 * Labels are Italian keys of t('…'). Pure data: also imported by the Node tests.
 */
export type SectionId = 'categories' | 'accounts' | 'investments' | 'movements' | 'analysis' | 'commitments' | 'review' | 'settings';

export type Section = {
  id: SectionId;
  label: string;
  icon: IconName;
  /** Path of the page. */
  href: string;
  /** Name of the route inside app/(tabs), for the sections that live there. */
  tab?: string;
  /** Other paths that belong to the section (to highlight it). */
  paths: string[];
  /** Where it appears on the phone: one of the four tabs, a link from the Categorie page, or a header icon. */
  mobile: { kind: 'tab'; order: 1 | 2 | 4 | 5 } | { kind: 'home-link' } | { kind: 'header' } | { kind: 'accounts-switch' };
  desktop: { group: 'main' | 'tools' | 'footer'; order: number };
  /** Number shown next to it. */
  badge?: 'pendingDrafts';
  /** With a badge: the desktop link appears only while the number is above zero (Da rivedere, when drafts wait). */
  hideWhenEmpty?: boolean;
  /** Shown only when the matching setting is on (V2-10: Investimenti, off by default). */
  optional?: 'investments';
};

export const sections: readonly Section[] = [
  { id: 'categories', label: 'Categorie', icon: 'grid', href: '/', tab: 'index', paths: ['/'],
    mobile: { kind: 'tab', order: 1 }, desktop: { group: 'main', order: 1 } },
  { id: 'accounts', label: 'Conti', icon: 'wallet', href: '/accounts', tab: 'accounts', paths: ['/accounts', '/account'],
    mobile: { kind: 'tab', order: 2 }, desktop: { group: 'main', order: 2 } },
  { id: 'investments', label: 'Investimenti', icon: 'chartUp', href: '/investments', paths: ['/investments', '/securities'],
    mobile: { kind: 'accounts-switch' }, desktop: { group: 'main', order: 2.5 }, optional: 'investments' },
  { id: 'movements', label: 'Movimenti', icon: 'list', href: '/movements', tab: 'movements', paths: ['/movements'],
    mobile: { kind: 'tab', order: 4 }, desktop: { group: 'main', order: 3 } },
  { id: 'analysis', label: 'Analisi', icon: 'chart', href: '/analysis', tab: 'analysis', paths: ['/analysis', '/plan', '/forecast'],
    mobile: { kind: 'tab', order: 5 }, desktop: { group: 'main', order: 4 } },
  { id: 'commitments', label: 'Impegni', icon: 'commitments', href: '/commitments',
    paths: ['/commitments', '/reimbursements', '/debts', '/subscriptions', '/person', '/people'],
    mobile: { kind: 'home-link' }, desktop: { group: 'main', order: 5 } },
  { id: 'review', label: 'Da rivedere', icon: 'inbox', href: '/drafts', paths: ['/drafts', '/draft'],
    mobile: { kind: 'header' }, desktop: { group: 'tools', order: 1 }, badge: 'pendingDrafts', hideWhenEmpty: true },
  { id: 'settings', label: 'Impostazioni', icon: 'settings', href: '/settings',
    paths: ['/settings', '/categories', '/import', '/archive', '/backup-guide', '/sync', '/tags', '/tag', '/apple-pay', '/android-download', '/family-sync', '/key-rotation', '/spaces'],
    mobile: { kind: 'header' }, desktop: { group: 'footer', order: 1 } },
];

/** The four sections of the phone tab bar, left to right (the + sits between the second and the third). */
export const tabSections = sections
  .filter(section => section.mobile.kind === 'tab')
  .sort((a, b) => (a.mobile.kind === 'tab' && b.mobile.kind === 'tab' ? a.mobile.order - b.mobile.order : 0));

export function sidebarSections(group: Section['desktop']['group']) {
  return sections.filter(section => section.desktop.group === group).sort((a, b) => a.desktop.order - b.desktop.order);
}

/** The section a path belongs to, if any. */
export function sectionForPath(path: string) {
  return sections.find(section => section.paths.some(prefix => prefix === '/' ? path === '/' : path === prefix || path.startsWith(`${prefix}/`)));
}
