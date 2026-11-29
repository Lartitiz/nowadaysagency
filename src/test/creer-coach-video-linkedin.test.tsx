import React, { StrictMode, useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import CreerUnifie from '@/pages/CreerUnifie';
import { ideaCreateLink } from '@/lib/idea-create-link';
import { loadFlowState, saveFlowState, setFlowUserId, setFlowWorkspaceId } from '@/hooks/use-flow-persistence';

// Assistant d'idées ouvert depuis une vidéo LinkedIn (29/11/2026) : l'idée
// choisie revenait en reel Instagram (drapeau LinkedIn remis à faux, canal non
// envoyé aux questions). La vidéo reste une vidéo LinkedIn.
const mocks = vi.hoisted(() => ({
  generate: vi.fn(), formatNext: vi.fn(), generateQuestions: vi.fn(),
  inserts: [] as any[], insertError: null as any, generating: false,
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), loading: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock('sonner', async (importOriginal) => ({ ...(await importOriginal<any>()), toast: mocks.toast }));
vi.mock('@/contexts/AuthContext', () => ({ AuthProvider: ({ children }: any) => children, useAuth: () => ({ user: { id: 'owner' }, session: { user: { id: 'owner' } } }) }));
vi.mock('@/hooks/use-workspace-query', () => ({ useWorkspaceId: () => 'owner', useWorkspaceReady: () => true, useIsOwnSpace: () => true, useWorkspaceFilter: () => ({ column: 'workspace_id', value: 'owner' }) }));
vi.mock('@/contexts/DemoContext', () => ({ DemoProvider: ({ children }: any) => children, useDemoContext: () => ({ isDemoMode: false }) }));
vi.mock('@/hooks/use-pending-brand-review', () => ({ usePendingBrandReview: () => ({ checking: false, pending: false }) }));
vi.mock('@/hooks/use-branding', () => ({ useBrandCharter: () => ({ data: null }) }));
vi.mock('@/hooks/use-activity-examples', () => ({ useActivityExamples: () => ({ activityText: '' }) }));
vi.mock('@/hooks/use-user-plan', () => ({ useUserPlan: () => ({ remainingWithBonus: () => 20, plan: 'free', verified: true, loading: false, usage: {}, refresh: () => {} }) }));
vi.mock('@/hooks/use-user-photos', () => ({ useUserPhotos: () => ({ data: [] }) }));
vi.mock('@/hooks/use-photo-wishlist', () => ({ usePhotoWishlistMutations: () => ({}) }));
vi.mock('@/hooks/use-carousel-autosave', () => ({ useCarouselAutosave: () => ({ flush: async () => true }) }));
vi.mock('@/hooks/use-carousel-quality', () => ({ useCarouselQuality: () => ({}) }));
vi.mock('@/hooks/use-linkedin-carousel-caption', () => ({ useLinkedInCarouselCaption: () => ({}) }));
vi.mock('@/hooks/use-user-slides-generate', () => ({ useUserSlidesGenerate: () => ({}) }));
vi.mock('@/hooks/use-select-inspiration-proposal', () => ({ useSelectInspirationProposal: () => ({}) }));
vi.mock('@/hooks/use-do-generate', () => ({ useDoGenerate: () => ({ doGenerate: mocks.generate }) }));
vi.mock('@/hooks/use-generate-visuals', () => ({ useGenerateVisuals: () => ({ handleGenerateVisuals: async () => {} }) }));
vi.mock('@/hooks/use-open-in-canva', () => ({ useOpenInCanva: () => ({}) }));
vi.mock('@/hooks/use-social-connections', () => ({ useSocialConnections: () => ({ isConnected: () => false, getTokenExpiry: () => null, known: true }) }));
vi.mock('@/hooks/use-content-generator', () => ({ useContentGenerator: () => {
  const [result, setResult] = useState(null); const [questions, setQuestions] = useState([]);
  return { result, setResult, questions, setQuestions, generating: mocks.generating, reset: () => { setResult(null); setQuestions([]); }, streamReset: () => {}, generate: mocks.generate, generateQuestions: mocks.generateQuestions };
} }));
vi.mock('@/hooks/use-format-next', () => ({ useFormatNext: () => ({ handleFormatNext: mocks.formatNext }) }));
vi.mock('@/components/AppHeader', () => ({ default: () => null }));
vi.mock('@/components/SubPageHeader', () => ({ default: () => null }));
vi.mock('@/components/dashboard/ContentCoachingDialog', () => ({ default: () => null }));
vi.mock('@/components/creer/CreerTransformTab', () => ({ default: () => null }));
vi.mock('@/components/creer/CreerStepIdea', () => ({ default: (p: any) => <div>
  <p>Étape idée</p>
  <button onClick={() => p.onCoachingSelect({ subject: 'Mon raté de la semaine', format: 'reel', objective: 'inspirer', canal: 'linkedin' })}>Idée vidéo LinkedIn</button>
  <button onClick={() => p.onCoachingSelect({ subject: 'Mon raté de la semaine', format: 'reel', objective: 'inspirer', canal: 'instagram' })}>Idée reel Instagram</button>
</div> }));
vi.mock('@/components/creer/CreerStepFormat', () => ({ default: (p: any) => <div>
  <p>Étape format</p>
  <button onClick={() => { p.onSelectionChange({ channel: 'instagram', format: 'reel', carouselSubMode: null, slideLength: 'auto' }); p.onNext('reel'); }}>Passer au reel</button>
</div> }));
vi.mock('@/components/creer/CreerStepResult', () => ({ default: (p: any) => <div data-testid="result">Contenu {p.format}</div> }));
vi.mock('@/components/creer/PublishOrScheduleDialog', () => ({ default: () => null }));
vi.mock('@/components/SaveToIdeasDialog', () => ({ SaveToIdeasDialog: () => null }));
vi.mock('@/lib/posthog-lazy', () => ({ posthog: { capture: () => {} } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: (table: string) => {
  const q: any = { then: (resolve: any, reject: any) => Promise.resolve({ data: [], error: null }).then(resolve, reject) };
  for (const key of ['select', 'eq', 'in', 'order', 'limit', 'update', 'upsert', 'not', 'is']) q[key] = () => q;
  q.insert = (row: any) => { mocks.inserts.push({ table, row }); return q; };
  q.single = () => Promise.resolve(mocks.insertError ? { data: null, error: mocks.insertError } : { data: { id: 'copie-1', updated_at: 'version' }, error: null });
  q.maybeSingle = () => Promise.resolve({ data: null, error: null });
  return q;
} } }));


function ouvrir() {
  saveFlowState({ step: 'idea', ideaText: '', objective: 'visibilite' });
  render(<StrictMode><MemoryRouter initialEntries={['/creer']}><Routes><Route path="/creer" element={<CreerUnifie />} /></Routes></MemoryRouter></StrictMode>);
}

beforeEach(() => {
  cleanup(); vi.spyOn(window, 'scrollTo').mockImplementation(() => {}); vi.clearAllMocks();
  sessionStorage.clear(); localStorage.clear();
  setFlowUserId('owner'); setFlowWorkspaceId('owner');
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/'); });

describe("Idée choisie dans l'assistant d'idées pour une vidéo", () => {
  it('canal LinkedIn : les questions partent pour LinkedIn et la vidéo reste LinkedIn', async () => {
    ouvrir();
    fireEvent.click(await screen.findByText('Idée vidéo LinkedIn'));
    await waitFor(() => expect(mocks.generateQuestions).toHaveBeenCalledWith(expect.objectContaining({ format: 'reel', channel: 'linkedin' })));
    await waitFor(() => expect(loadFlowState()?.isLinkedInCarousel).toBe(true));
    expect(loadFlowState()?.selectedFormat).toBe('reel');
  });

  it('canal Instagram : rien ne change, aucun canal LinkedIn', async () => {
    ouvrir();
    fireEvent.click(await screen.findByText('Idée reel Instagram'));
    await waitFor(() => expect(mocks.generateQuestions).toHaveBeenCalledWith(expect.objectContaining({ format: 'reel' })));
    expect(mocks.generateQuestions.mock.calls[0][0].channel).toBeUndefined();
    await waitFor(() => expect(loadFlowState()?.selectedFormat).toBe('reel'));
    expect(loadFlowState()?.isLinkedInCarousel).toBeFalsy();
  });
});

describe("Idée « vidéo LinkedIn » gardée dans Mes idées puis ouverte dans /creer", () => {
  const ouvrirIdee = (canal: string) => render(<StrictMode><MemoryRouter initialEntries={[{ pathname: '/creer', search: `?sujet=Mon+rat%C3%A9&format=reel&canal=${canal}&objectif=visibilite&idea_id=i1`, state: { fromIdeas: true, ideaId: 'i1', format: 'reel' } }]}><Routes><Route path="/creer" element={<CreerUnifie />} /></Routes></MemoryRouter></StrictMode>);

  it('canal LinkedIn : le parcours part en vidéo LinkedIn', async () => {
    ouvrirIdee('linkedin');
    await waitFor(() => expect(mocks.formatNext).toHaveBeenCalledWith('reel', undefined, expect.objectContaining({ linkedinCarousel: true })));
  });

  it('page Mes idées (lien de ideaCreateLink, sans `fromIdeas`) : vidéo LinkedIn aussi', async () => {
    const link = ideaCreateLink({ id: 'i1', titre: 'Mon raté', format: 'reel', canal: 'linkedin', objectif: 'visibilite', angle: 'Un angle' } as any);
    const [pathname, search] = link.to.split('?');
    render(<StrictMode><MemoryRouter initialEntries={[{ pathname, search: `?${search}`, state: link.state }]}><Routes><Route path="/creer" element={<CreerUnifie />} /></Routes></MemoryRouter></StrictMode>);
    await waitFor(() => expect(mocks.formatNext).toHaveBeenCalledWith('reel', 'Un angle', expect.objectContaining({ linkedinCarousel: true })));
  });

  it('canal Instagram : reel Instagram, comme avant', async () => {
    ouvrirIdee('instagram');
    await waitFor(() => expect(mocks.formatNext).toHaveBeenCalled());
    expect(mocks.formatNext.mock.calls[0][2]?.linkedinCarousel).toBeUndefined();
  });
});
