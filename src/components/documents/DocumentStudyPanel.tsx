"use client";

import * as React from "react";
import { BookOpenText, ChevronDown, ChevronUp, ListChecks, Maximize2, Minimize2, NotebookPen, PanelRightClose, Sparkles } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AiLanguagePicker } from "@/components/ai/AiLanguagePicker";
import { SummaryPane } from "@/components/video/SummaryPane";
import { OfflineGuard } from "@/components/pwa/OfflineGuard";
import type { QuizQuestion } from "@/types";
import type { DocumentStudy } from "@/hooks/useDocumentStudy";

interface DocumentStudyPanelProps {
  study: DocumentStudy;
  /** PDF documents get the page-explanation tab and page-numbered notes. */
  isPdf: boolean;
  onJumpToNotePage: () => void;
}

function toolsProps({ study, isPdf, onJumpToNotePage }: DocumentStudyPanelProps) {
  return {
    summary: study.summary,
    note: study.note,
    questions: study.questions,
    selectedAnswers: study.selectedAnswers,
    quizSubmitted: study.quizSubmitted,
    quizResult: study.quizResult,
    generatingSummary: study.generatingSummary,
    generatingQuiz: study.generatingQuiz,
    activeTab: study.studyTab,
    explanation: study.explanation,
    explanationPage: study.explanationPage,
    explainingPage: study.explainingPage,
    showExplain: isPdf,
    showPageNotes: isPdf,
    notePageNumber: study.notePageNumber,
    onSummaryChange: study.setSummary,
    onSummaryBlur: study.handleSummaryBlur,
    onNoteChange: study.setNote,
    onNoteBlur: study.handleNoteBlur,
    onNotePageNumberChange: study.setNotePageNumber,
    onJumpToNotePage,
    onTabChange: study.setStudyTab,
    languagePicker: (
      <AiLanguagePicker value={study.language} onChange={study.setLanguage} disabled={!study.languageReady || study.generatingSummary || study.generatingQuiz || study.explainingPage} />
    ),
    onGenerateSummary: study.handleGenerateSummary,
    onGenerateQuiz: study.handleGenerateQuiz,
    onAnswer: (questionId: string, answerId: string) => study.setSelectedAnswers((previous) => ({ ...previous, [questionId]: answerId })),
    onSubmitQuiz: study.handleQuizSubmit,
  };
}

/** Desktop sidebar: summary, quiz, notes and (PDF only) page explanation tabs. */
export function DocumentStudyPanel(props: DocumentStudyPanelProps) {
  return (
    <aside className="hidden min-w-0 lg:block lg:min-h-0 lg:overflow-y-auto">
      <DocumentStudyTools {...toolsProps(props)} />
    </aside>
  );
}

/**
 * "Bottom" dock (large screens): a drawer under the reader. Collapsed it is one 44 px bar; expanded it
 * takes up to 45 dvh (70 dvh when enlarged) and scrolls, so the PDF stays visible above it.
 */
export function DocumentStudyDrawer({ onHide, ...props }: DocumentStudyPanelProps & { onHide: () => void }) {
  const [open, setOpen] = React.useState(false);
  const [tall, setTall] = React.useState(false);
  const tabs: Array<[string, string]> = [["summary", "Summary"], ["quiz", "Quiz"], ["notes", "Notes"]];
  return (
    <section className="hidden shrink-0 rounded-md border border-border bg-card lg:block" aria-label="Study tools">
      <div className="flex items-center gap-1 p-1">
        <Button type="button" variant="ghost" size="sm" className="gap-1.5" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}Study tools
        </Button>
        {tabs.map(([value, label]) => (
          <Button key={value} type="button" variant={open && props.study.studyTab === value ? "secondary" : "ghost"} size="sm" onClick={() => { props.study.setStudyTab(value); setOpen(true); }}>{label}</Button>
        ))}
        <div className="ml-auto flex items-center gap-1">
          {open && (
            <Button type="button" variant="ghost" size="icon" title={tall ? "Smaller" : "Larger"} aria-label={tall ? "Make the study tools smaller" : "Make the study tools larger"} onClick={() => setTall((value) => !value)}>
              {tall ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </Button>
          )}
          <Button type="button" variant="ghost" size="icon" title="Hide the study panel" aria-label="Hide the study panel" onClick={onHide}><PanelRightClose className="h-4 w-4" /></Button>
        </div>
      </div>
      {open && (
        <div className={`motion-safe:animate-in motion-safe:slide-in-from-bottom-2 motion-safe:fade-in overflow-y-auto border-t border-border p-3 ${tall ? "max-h-[70dvh]" : "max-h-[45dvh]"}`}>
          <DocumentStudyTools {...toolsProps(props)} />
        </div>
      )}
    </section>
  );
}

/** Mobile entry point: a button that opens the same tools in a bottom sheet. */
export function DocumentStudyMobileSheet(props: DocumentStudyPanelProps) {
  const [mobileStudyOpen, setMobileStudyOpen] = React.useState(false);
  const [full, setFull] = React.useState(false);
  // The open sheet owns one history entry, so Android's Back button closes it instead of leaving the page.
  React.useEffect(() => {
    if (!mobileStudyOpen) return;
    const onPop = () => setMobileStudyOpen(false);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [mobileStudyOpen]);
  const openSheet = () => {
    window.history.pushState({ ...window.history.state, slStudySheet: true }, "");
    setMobileStudyOpen(true);
  };
  const changeOpen = (open: boolean) => {
    if (open) openSheet();
    else if (window.history.state?.slStudySheet) window.history.back();
    else setMobileStudyOpen(false);
  };
  return (
    <div className="shrink-0 pb-[env(safe-area-inset-bottom)] lg:hidden">
      <Button type="button" variant="outline" className="w-full gap-2" onClick={openSheet}>
        <BookOpenText className="h-4 w-4" /> Summary, quiz, and notes
      </Button>
      <Dialog open={mobileStudyOpen} onOpenChange={changeOpen}>
        <DialogContent className={`${full ? "h-[92dvh]" : "h-[55dvh]"} content-start bottom-0 left-0 top-auto max-h-[92dvh] max-w-none translate-x-0 translate-y-0 overflow-y-auto w-full rounded-b-none rounded-t-lg p-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:hidden`}>
          <DialogHeader className="flex-row items-center justify-between pr-8">
            <DialogTitle>Study panel</DialogTitle>
            <Button type="button" variant="ghost" size="icon" aria-label={full ? "Make the study panel smaller" : "Make the study panel full height"} onClick={() => setFull((value) => !value)}>
              {full ? <Minimize2 /> : <Maximize2 />}
            </Button>
          </DialogHeader>
          <DocumentStudyTools {...toolsProps(props)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DocumentStudyTools({
  summary,
  note,
  questions,
  selectedAnswers,
  quizSubmitted,
  quizResult,
  generatingSummary,
  generatingQuiz,
  activeTab,
  explanation,
  explanationPage,
  explainingPage,
  showExplain,
  showPageNotes,
  notePageNumber,
  onSummaryChange,
  onSummaryBlur,
  onNoteChange,
  onNoteBlur,
  onNotePageNumberChange,
  onJumpToNotePage,
  onTabChange,
  onGenerateSummary,
  onGenerateQuiz,
  onAnswer,
  onSubmitQuiz,
  languagePicker,
}: {
  languagePicker: React.ReactNode;
  summary: string;
  note: string;
  questions: QuizQuestion[] | null;
  selectedAnswers: Record<string, string>;
  quizSubmitted: boolean;
  quizResult: { score: number; total: number } | null;
  generatingSummary: boolean;
  generatingQuiz: boolean;
  activeTab: string;
  explanation: string;
  explanationPage: number | null;
  explainingPage: boolean;
  showExplain: boolean;
  showPageNotes: boolean;
  notePageNumber: number | null;
  onSummaryChange: (value: string) => void;
  onSummaryBlur: () => void;
  onNoteChange: (value: string) => void;
  onNoteBlur: () => void;
  onNotePageNumberChange: (value: number | null) => void;
  onJumpToNotePage: () => void;
  onTabChange: (value: string) => void;
  onGenerateSummary: () => void;
  onGenerateQuiz: () => void;
  onAnswer: (questionId: string, answerId: string) => void;
  onSubmitQuiz: () => void;
}) {
  return (
    <Card className="min-w-0">
      <Tabs value={activeTab} onValueChange={onTabChange}>
        <TabsList className="sticky top-[var(--app-header-offset)] z-10 flex w-full justify-start rounded-none rounded-t-md border-b border-border bg-card">
          <TabsTrigger value="summary" className="gap-1.5"><BookOpenText className="h-4 w-4" />Summary</TabsTrigger>
          <TabsTrigger value="quiz" className="gap-1.5"><ListChecks className="h-4 w-4" />Quiz</TabsTrigger>
          <TabsTrigger value="notes" className="gap-1.5"><NotebookPen className="h-4 w-4" />Notes</TabsTrigger>
          {showExplain && <TabsTrigger value="explain" className="gap-1.5"><Sparkles className="h-4 w-4" />Explain</TabsTrigger>}
        </TabsList>
        <CardContent className="space-y-3 p-3">
          <div className="flex justify-end">{languagePicker}</div>
          <TabsContent value="summary" className="mt-0 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold">Summary</h2>
              <OfflineGuard reason="AI summary needs an internet connection">
                <Button size="sm" variant="outline" className="gap-1.5" onClick={onGenerateSummary} loading={generatingSummary} loadingText="Generating…">
                  <Sparkles className="h-4 w-4" /> Generate
                </Button>
              </OfflineGuard>
            </div>
            <SummaryPane value={summary} onChange={onSummaryChange} onBlur={onSummaryBlur} emptyHint="No summary yet — generate one from the file's contents." />
          </TabsContent>

          <TabsContent value="quiz" className="mt-0 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold">Quiz</h2>
              <OfflineGuard reason="Generating a quiz needs an internet connection">
                <Button size="sm" variant="outline" className="gap-1.5" onClick={onGenerateQuiz} loading={generatingQuiz} loadingText="Generating…">
                  <ListChecks className="h-4 w-4" /> Generate
                </Button>
              </OfflineGuard>
            </div>
            {!questions && <p className="text-sm text-muted-foreground">No quiz yet — generate one from the file&apos;s contents.</p>}
            {questions?.map((question, index) => (
              <div key={question.id} className="rounded-md border border-border p-3">
                <p className="mb-2 text-sm font-medium">{index + 1}. {question.prompt}</p>
                <div className="space-y-1.5">
                  {question.options.map((option) => {
                    const isPicked = selectedAnswers[question.id] === option.id;
                    const isCorrect = option.id === question.correctOptionId;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => onAnswer(question.id, option.id)}
                        disabled={quizSubmitted}
                        aria-pressed={isPicked}
                        className={`block w-full rounded-md border px-3 py-1.5 text-left text-sm transition-colors ${
                          quizSubmitted
                            ? isCorrect ? "border-success bg-success/10" : isPicked ? "border-destructive bg-destructive/10" : "border-border"
                            : isPicked ? "border-primary bg-accent/10" : "border-border hover:bg-muted/50"
                        }`}
                      >{option.text}</button>
                    );
                  })}
                </div>
                {quizSubmitted && <p className="mt-2 text-xs text-muted-foreground">{question.explanation}</p>}
              </div>
            ))}
            {questions && !quizSubmitted && <Button onClick={onSubmitQuiz} className="w-full">Submit quiz</Button>}
            {quizSubmitted && quizResult && <div className="rounded-md border border-border bg-muted/40 p-3 text-sm">Result: {quizResult.score} / {quizResult.total} correct</div>}
          </TabsContent>

          <TabsContent value="notes" className="mt-0 space-y-3">
            <h2 className="font-display text-base font-semibold">Notes</h2>
            {showPageNotes && (
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-32 flex-1 space-y-1">
                  <Label htmlFor="document-note-page">Page (optional)</Label>
                  <Input
                    id="document-note-page"
                    type="number"
                    min={1}
                    max={100000}
                    value={notePageNumber ?? ""}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      onNotePageNumberChange(Number.isInteger(value) && value > 0 ? value : null);
                    }}
                    onBlur={onNoteBlur}
                    placeholder="Page number"
                  />
                </div>
                {notePageNumber && <Button type="button" variant="outline" size="sm" onClick={onJumpToNotePage}>Go to page</Button>}
              </div>
            )}
            <SummaryPane
              noun="note"
              value={note}
              onChange={onNoteChange}
              onBlur={onNoteBlur}
              placeholder="Write a note about this document…"
              emptyHint="No note yet. Write one in the editor."
            />
          </TabsContent>
          {showExplain && (
            <TabsContent value="explain" className="mt-0 space-y-3">
              <h2 className="font-display text-base font-semibold">Page explanation{explanationPage ? ` · Page ${explanationPage}` : ""}</h2>
              {explainingPage ? <p className="text-sm text-muted-foreground">Preparing an explanation…</p> : explanation ? (
                <div className="whitespace-pre-wrap break-words rounded-md border border-border bg-muted/30 p-3 text-sm leading-6">{explanation}</div>
              ) : <p className="text-sm text-muted-foreground">Choose “Explain this page” in the reader to get a page-specific explanation.</p>}
            </TabsContent>
          )}
        </CardContent>
      </Tabs>
    </Card>
  );
}
