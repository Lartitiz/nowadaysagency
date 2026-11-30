// « Voir la photo » (30/11/2026) : un outil du Studio vient de créer une photo
// et envoie vers « Mes photos » pour ouvrir sa fiche. La liste gardée en mémoire
// date d'avant cette photo : la page doit attendre sa relecture, pas renoncer.
import { MemoryRouter } from "react-router-dom";
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  query: {
    data: undefined as any,
    isLoading: false,
    isError: false,
    isFetching: false,
    error: null as any,
    refetch: vi.fn(),
  },
  invalidate: vi.fn(),
  space: "space-a",
  preparation: null as any,
}));

vi.mock("@/components/AppHeader", () => ({ default: () => null }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock("@/hooks/use-user-photos", () => ({
  useUserPhotos: () => state.query,
  useRetryPhotoRetouch: () => ({ retry: vi.fn(), isRetrying: null }),
  useUploadLibraryPhotos: () => ({ mutate: vi.fn(), progress: null, pendingUploads: [] }),
}));
vi.mock("@/contexts/WorkspaceContext", () => ({
  useWorkspace: () => ({ activeWorkspace: { id: state.space }, loading: false }),
}));
vi.mock("@/lib/photo-storage", () => ({ deletePhotoCompletely: vi.fn() }));
vi.mock("@/lib/invoke-with-timeout", () => ({ invokeWithTimeout: vi.fn().mockResolvedValue({ data: null, error: null }) }));
vi.mock("@/components/photos/PhotoShootEmptyState", () => ({
  PhotoShootEmptyState: () => <div>INITIAL_PHOTO_STATE</div>,
}));
vi.mock("@/components/photos/PhotoCard", () => ({
  PhotoCard: ({ photo, onOpen }: any) => <button onClick={() => onOpen(photo)}>Ouvrir {photo.name}</button>,
}));
vi.mock("@/components/photos/PhotoUploadingCard", () => ({ PhotoUploadingCard: () => null }));
vi.mock("@/components/photos/PhotoRetouchDialog", () => ({ PhotoRetouchDialog: () => null }));
vi.mock("@/components/photos/PhotoLibraryPickerDialog", () => ({ PhotoLibraryPickerDialog: () => null }));
vi.mock("@/components/photos/PhotoDetailDialog", () => ({ PhotoDetailDialog: ({ photo, open }: any) => open && photo ? <p>FICHE {photo.name}</p> : null }));
vi.mock("@/components/photos/PackshotDialog", () => ({ PackshotDialog: () => null }));
vi.mock("@/components/photos/MiseEnSceneDialog", () => ({ MiseEnSceneDialog: () => null }));
vi.mock("@/components/photos/PortraitProDialog", () => ({ PortraitProDialog: () => null }));
vi.mock("@/components/photos/OfferMockupDialog", () => ({ OfferMockupDialog: () => null }));
vi.mock("@/components/photos/AvantApresDialog", () => ({ AvantApresDialog: () => null }));
vi.mock("@/components/photos/PhotoWishlistPanel", () => ({ PhotoWishlistPanel: () => null }));
vi.mock("@/components/photos/SitePhotoImportDialog", () => ({ SitePhotoImportDialog: () => null }));

vi.mock("@/components/photos/PhotoPreparationDialog", () => ({ default: (props: any) => { state.preparation = props; return <p>PREPARATION</p>; } }));

import PhotosPage from "@/pages/PhotosPage";

const photo = (id: string, name: string) => ({ id, name, kind: "produit", status: "ready", description: name, tags: [] });
const arrive = { pathname: "/photos", state: { studioPhotoId: "neuve", studioWorkspaceId: "space-a" } };
const page = () => <MemoryRouter initialEntries={[arrive]}><PhotosPage /></MemoryRouter>;

beforeEach(() => {
  state.space = "space-a";
  state.query = { data: [photo("p1", "Tasse")], isLoading: false, isError: false, isFetching: true, error: null, refetch: vi.fn() };
});
afterEach(cleanup);

it("ouvre la fiche de la photo neuve une fois la liste relue", () => {
  const view = render(page());
  expect(screen.queryByText(/FICHE/)).toBeNull();
  state.query = { ...state.query, data: [photo("neuve", "Tasse — packshot"), photo("p1", "Tasse")], isFetching: false };
  view.rerender(page());
  expect(screen.getByText("FICHE Tasse — packshot")).toBeInTheDocument();
});

it("renonce sans rien ouvrir si la photo n'est pas dans la liste relue", () => {
  state.query = { ...state.query, isFetching: false };
  render(page());
  expect(screen.queryByText(/FICHE/)).toBeNull();
});
