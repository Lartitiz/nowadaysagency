import React from 'react';
// Mes idées : depuis le 30/11/2026, une seule liste chronologique. Le choix I8
// (18/10/2026, idées du diagnostic en tête) et les deux onglets du 26/11 sont abandonnés.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ ready: true, scope: 'A', column: 'workspace_id', read: vi.fn(), rpc: vi.fn(), full: vi.fn(), selects: [] as string[] }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'user' } }) }));
vi.mock('@/hooks/use-workspace-query', () => ({
  useWorkspaceReady: () => state.ready,
  useWorkspaceFilter: () => ({ column: state.column, value: state.scope }),
  useWorkspaceId: () => state.scope,
}));
vi.mock('@/components/AppHeader', () => ({ default: () => null }));
vi.mock('@/components/ContentPreview', () => ({ ContentPreview: () => null }));
vi.mock('@/components/calendar/CalendarIdeasSidebar', () => ({ AddIdeaDialog: () => null }));
vi.mock('@/components/ui/textarea-with-voice', () => ({ TextareaWithVoice: (props: any) => <textarea {...props} /> }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...args: any[]) => state.rpc(...args), from: (table: string) => {
  const filters: any[] = [];
  const query: any = {
    select: (columns: string) => { state.selects.push(columns); return query; },
    not: () => query, neq: () => query,
    maybeSingle: () => state.full(filters),
    // Lectures « a-t-elle un contenu ? » (identifiants seulement).
    then: (ok: any, ko: any) => Promise.resolve({ data: [], error: null }).then(ok, ko),
    abortSignal: () => query,
    eq: (column: string, value: string) => { filters.push(['eq', column, value]); return query; },
    is: (column: string, value: null) => { filters.push(['is', column, value]); return query; },
    order: () => state.read(table, filters),
  };
  return query;
} } }));
import IdeasPage from '@/pages/IdeasPage';


const row = (id: string, titre: string, extra: Record<string, unknown>) => ({ id, titre, format: 'carousel', canal: 'instagram', status: 'to_explore', ...extra });
const IDEAS = [
  row('neuf', 'Carrousel tout neuf', { status: 'drafting', has_content: true, created_at: '2026-10-18T10:00:00Z', updated_at: '2026-10-18T10:00:00Z' }),
  row('gardee', 'Idée gardée récente', { has_content: false, created_at: '2026-10-10T10:00:00Z' }),
  row('diag2', 'Deuxième idée du diagnostic', { has_content: false, source_module: 'diagnostic', created_at: '2026-08-01T10:05:00Z', updated_at: '2026-10-18T09:00:00Z' }),
  row('diag', 'Idée du diagnostic', { has_content: false, source_module: 'diagnostic', created_at: '2026-08-01T10:00:00Z' }),
  row('cal', 'Déjà au calendrier', { status: 'planned', calendar_post_id: 'p1', created_at: '2026-10-17T10:00:00Z' }),
];
const BRIEF = { id: 'brief', subject: 'Demande commencée', created_at: '2026-10-16T10:00:00Z' };
beforeEach(() => {
  state.ready = true; state.scope = 'A'; state.column = 'workspace_id'; state.selects = [];
  state.read.mockReset().mockImplementation((table: string) => ({ data: table === 'saved_ideas' ? IDEAS : [BRIEF], error: null }));
  state.rpc.mockReset().mockResolvedValue({ data: [], error: null });
});
afterEach(cleanup);

// Une seule liste depuis le 30/11/2026 (plus d'onglets), du plus récent au plus ancien.
const titles = (root: HTMLElement) => Array.from(root.querySelectorAll('li')).map((li) => li.querySelector('h3')?.textContent);

it('une seule liste : idées et contenus mêlés, du plus récent au plus ancien, idées du diagnostic à leur date', async () => {
  render(<MemoryRouter initialEntries={['/idees']}><IdeasPage /></MemoryRouter>);
  const list = await screen.findByTestId('ideas-list');
  await waitFor(() => expect(titles(list)).toHaveLength(6));
  expect(titles(list)).toEqual(['Carrousel tout neuf', 'Deuxième idée du diagnostic', 'Déjà au calendrier', 'Demande commencée', 'Idée gardée récente', 'Idée du diagnostic']);
  expect(screen.queryByRole('tab')).toBeNull();
  expect(screen.getByTestId('ideas-filter-tout')).toHaveTextContent('6');
  expect(screen.getByTestId('ideas-filter-idees')).toHaveTextContent('3');
  expect(screen.getByTestId('ideas-filter-crees')).toHaveTextContent('3');
  expect(screen.getByTestId('ideas-filter-calendrier')).toHaveTextContent('1');
});

it('« juste une idée » et « déjà créé » se voient sur la carte', async () => {
  render(<MemoryRouter initialEntries={['/idees']}><IdeasPage /></MemoryRouter>);
  const list = await screen.findByTestId('ideas-list');
  await waitFor(() => expect(titles(list)).toHaveLength(6));
  expect(screen.getAllByTestId('idea-todo-card')).toHaveLength(3);
  screen.getAllByTestId('idea-todo-card').forEach((card) => expect(card).toHaveTextContent('Juste une idée'));
  const badges = Array.from(list.querySelectorAll('[data-testid="content-badge"]')).map((b) => b.textContent);
  expect(badges).toEqual(['✓ Créé', '📅 Au calendrier', 'Pas terminé']);
  const brief = screen.getByTestId('brief-card');
  expect(brief.querySelector('[data-testid="idea-cover"]')).toHaveTextContent('Demande commencée');
  expect(screen.queryByText(/Demande en cours|Demande à reprendre/)).toBeNull();
});

it('les pastilles filtrent : juste des idées, au calendrier', async () => {
  render(<MemoryRouter initialEntries={['/idees']}><IdeasPage /></MemoryRouter>);
  const list = await screen.findByTestId('ideas-list');
  await waitFor(() => expect(titles(list)).toHaveLength(6));
  fireEvent.click(screen.getByTestId('ideas-filter-idees'));
  expect(titles(screen.getByTestId('ideas-list'))).toEqual(['Deuxième idée du diagnostic', 'Idée gardée récente', 'Idée du diagnostic']);
  fireEvent.click(screen.getByTestId('ideas-filter-calendrier'));
  expect(titles(screen.getByTestId('ideas-list'))).toEqual(['Déjà au calendrier']);
});

it('les anciennes adresses ouvrent la liste entière', async () => {
  for (const url of ['/idees?etat=created', '/idees?vue=contenus', '/idees?vue=idees']) {
    render(<MemoryRouter initialEntries={[url]}><IdeasPage /></MemoryRouter>);
    const list = await screen.findByTestId('ideas-list');
    await waitFor(() => expect(titles(list)).toHaveLength(6));
    cleanup();
  }
});

it('le même sujet commencé plusieurs fois n’apparaît qu’une fois, et le tri par format ne garde que ce format', async () => {
  state.read.mockReset().mockImplementation((table: string) => ({ data: table === 'saved_ideas' ? [
    row('reel', 'Mon reel', { format: 'reel', status: 'drafting', has_content: true, created_at: '2026-10-18T10:00:00Z' }),
    row('car', 'Mon carrousel', { format: 'post_carrousel', status: 'drafting', has_content: true, created_at: '2026-10-17T10:00:00Z' }),
  ] : [
    { id: 'b1', subject: 'La pré-commercialisation', format: 'carousel', created_at: '2026-04-13T10:00:00Z' },
    { id: 'b2', subject: 'La pré-commercialisation', format: 'carousel', created_at: '2026-04-15T10:00:00Z' },
  ], error: null }));
  render(<MemoryRouter initialEntries={['/idees']}><IdeasPage /></MemoryRouter>);
  await waitFor(() => expect(titles(screen.getByTestId('ideas-list'))).toEqual(['Mon reel', 'Mon carrousel', 'La pré-commercialisation']));
  fireEvent.change(screen.getByLabelText('Filtrer par format'), { target: { value: 'reel' } });
  expect(titles(screen.getByTestId('ideas-list'))).toEqual(['Mon reel']);
  fireEvent.change(screen.getByLabelText('Filtrer par format'), { target: { value: 'carousel' } });
  expect(titles(screen.getByTestId('ideas-list'))).toEqual(['Mon carrousel', 'La pré-commercialisation']);
});

// Vignettes à la Canva (13/11/2026) : une idée sans contenu n'a pas de faux
// visuel ; un contenu montre sa slide 1, sa story 1 ou le début de son texte.
it('montre la slide 1 des contenus qui en ont une, une page texte sinon, rien pour les idées', async () => {
  state.read.mockReset().mockImplementation((table: string) => ({ data: table === 'saved_ideas' ? [
    row('slide', 'Carrousel avec visuels', { status: 'drafting', has_content: true, created_at: '2026-10-18T10:00:00Z', cover: { kind: 'slide', html: '<div>Slide 1</div>', count: 8 } }),
    row('texte', 'Post sans visuel', { format: 'post', status: 'drafting', has_content: true, created_at: '2026-10-17T10:00:00Z', preview_data: { body: 'Le début de mon post' } }),
    row('vide', 'Idée sans contenu', { has_content: false, created_at: '2026-10-16T10:00:00Z' }),
  ] : [], error: null }));
  render(<MemoryRouter initialEntries={['/idees']}><IdeasPage /></MemoryRouter>);
  const list = await screen.findByTestId('ideas-list');
  await waitFor(() => expect(list.querySelectorAll('[data-testid="idea-cover"]')).toHaveLength(2));
  const covers = Array.from(list.querySelectorAll('[data-testid="idea-cover"]'));
  expect(covers.map((c) => c.getAttribute('data-cover'))).toEqual(['slide', 'text']);
  expect(covers[0]).toHaveTextContent('1/8');
  expect(covers[1]).toHaveTextContent('Le début de mon post');
  expect(screen.getByTestId('idea-todo-card').querySelector('[data-testid="idea-cover"]')).toBeNull();
  expect(state.selects.some((c) => c.includes('cover'))).toBe(true);
});

it('un brouillon de Créer pas encore écrit porte « Pas terminé » et son sujet, pas la phrase technique', async () => {
  state.read.mockReset().mockImplementation((table: string) => ({ data: table === 'saved_ideas' ? [
    row('brouillon', 'Visite de chantier', { has_content: true, created_at: '2026-10-18T10:00:00Z', draft_head: "Brouillon commencé (choix du format) : reprends-le là où tu t'étais arrêtée." }),
  ] : [], error: null }));
  render(<MemoryRouter initialEntries={['/idees']}><IdeasPage /></MemoryRouter>);
  const list = await screen.findByTestId('ideas-list');
  expect(list.querySelector('[data-testid="content-badge"]')).toHaveTextContent('Pas terminé');
  expect(list.querySelector('[data-testid="idea-cover"]')).toHaveTextContent('Visite de chantier');
  expect(list.querySelector('[data-testid="idea-cover"]')).not.toHaveTextContent('Brouillon commencé');
});
