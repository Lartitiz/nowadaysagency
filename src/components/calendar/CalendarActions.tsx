// Actions du calendrier, à droite de la ligne du mois : « Ajouter un contenu »
// et le menu ⋯ (préparer ma semaine, partager, importer, exporter).
// Avant le 30/11/2026, elles avaient leur propre bandeau sous un grand titre
// « Mon calendrier » : il prenait la place du calendrier (essai filmé du 30/11).
// Sorti de src/pages/Calendar.tsx (taille gelée).
import { useState } from "react";
import { toast } from "sonner";
import { Sparkles, Download, Link2, PenLine, FileInput, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CalendarShareDialog } from "@/components/calendar/CalendarShareDialog";
import { STATUS_LABELS, type CalendarPost } from "@/lib/calendar-constants";

function makePostToRow(seriesNameById: Record<string, string>) {
  return (p: CalendarPost) => {
    const sid = (p as any).series_id as string | null | undefined;
    const ep = (p as any).episode_number as number | null | undefined;
    return {
      Date: p.date, Thème: p.theme, Canal: p.canal, Format: p.format || "",
      Objectif: p.objectif || (p as any).category || "", Statut: STATUS_LABELS[p.status] || p.status,
      Série: sid ? (seriesNameById[sid] || "") : "",
      Épisode: ep ?? "",
      Notes: p.notes || "", Brouillon: (p.content_draft || "").slice(0, 200),
    };
  };
}

function fileDate() { return new Date().toISOString().slice(0, 10); }

function autoWidth(ws: any, rows: Record<string, any>[]) {
  if (rows.length === 0) return;
  const keys = Object.keys(rows[0]);
  ws["!cols"] = keys.map(k => ({ wch: Math.min(40, Math.max(k.length, ...rows.map(r => String(r[k] || "").length))) }));
}

export function CalendarActions({ filteredPosts, canalFilter, onCoachingOpen, onQuickBatchOpen, onImportOpen, seriesNameById, contentsUnavailable }: {
  filteredPosts: CalendarPost[];
  canalFilter: string;
  onCoachingOpen: () => void;
  onQuickBatchOpen: () => void;
  onImportOpen: () => void;
  seriesNameById: Record<string, string>;
  contentsUnavailable: boolean;
}) {
  const postToRow = makePostToRow(seriesNameById);
  const [shareOpen, setShareOpen] = useState(false);

  const exportCSV = () => {
    if (filteredPosts.length === 0) { toast("Aucun contenu à exporter pour cette période."); return; }
    const rows = filteredPosts.map(postToRow);
    const headers = Object.keys(rows[0]);
    const lines = [headers.join(";"), ...rows.map(r => headers.map(h => `"${String((r as any)[h]).replace(/"/g, '""')}"`).join(";"))];
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `calendrier-nowadays-${fileDate()}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const exportXLSX = async () => {
    if (filteredPosts.length === 0) { toast("Aucun contenu à exporter pour cette période."); return; }
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    if (canalFilter === "all") {
      const canals = [...new Set(filteredPosts.map(p => p.canal))];
      canals.forEach(canal => {
        const rows = filteredPosts.filter(p => p.canal === canal).map(postToRow);
        const ws = XLSX.utils.json_to_sheet(rows);
        autoWidth(ws, rows);
        XLSX.utils.book_append_sheet(wb, ws, canal.slice(0, 31));
      });
    } else {
      const rows = filteredPosts.map(postToRow);
      const ws = XLSX.utils.json_to_sheet(rows);
      autoWidth(ws, rows);
      XLSX.utils.book_append_sheet(wb, ws, "Posts");
    }
    XLSX.writeFile(wb, `calendrier-nowadays-${fileDate()}.xlsx`);
  };

  return (
    <>
      <Button size="sm" className="rounded-full gap-1.5" onClick={onQuickBatchOpen} aria-label="Ajouter un contenu">
        <PenLine className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Ajouter un contenu</span>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="rounded-full px-2.5" aria-label="Plus d'actions">
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem disabled={contentsUnavailable} onClick={onCoachingOpen} className="cursor-pointer gap-2">
            <Sparkles className="h-4 w-4" /> Préparer ma semaine
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setShareOpen(true)} className="cursor-pointer gap-2">
            <Link2 className="h-4 w-4" /> Partager le calendrier
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onImportOpen} className="cursor-pointer gap-2">
            <FileInput className="h-4 w-4" /> Importer un contenu
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={contentsUnavailable} onClick={exportXLSX} className="cursor-pointer gap-2">
            <Download className="h-4 w-4" /> Exporter en Excel
          </DropdownMenuItem>
          <DropdownMenuItem disabled={contentsUnavailable} onClick={exportCSV} className="cursor-pointer gap-2">
            <Download className="h-4 w-4" /> Exporter en CSV
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CalendarShareDialog open={shareOpen} onOpenChange={setShareOpen} />
    </>
  );
}
