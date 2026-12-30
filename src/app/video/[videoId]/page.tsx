"use client";

import { Page } from "@/components/layout/PageHeader";
import * as React from "react";
import Link from "next/link";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { useOfflineRouteParams, resolveRouteParam } from "@/hooks/useOfflineRouteParams";
import { useConnectivity } from "@/hooks/useConnectivity";
import { OfflineGuard } from "@/components/pwa/OfflineGuard";
import { OfflineVideoPlaceholder } from "@/components/video/OfflineVideoPlaceholder";
import { AppShell } from "@/components/layout/AppShell";
import { RequireAuth } from "@/components/auth/RequireAuth";
import { useAuth } from "@/components/auth/AuthProvider";
import { useShortcutHandler } from "@/components/shortcuts/ShortcutsProvider";
import { VideoPlayer } from "@/components/video/VideoPlayer";
import { VideoActionsBar, VideoNavigation } from "@/components/video/VideoActionsBar";
import { PlaylistSidebar } from "@/components/video/PlaylistSidebar";
import { WatchLayout } from "@/components/video/WatchLayout";
import { CollapsibleTitle } from "@/components/video/CollapsibleTitle";
import { useWatchLink } from "@/hooks/useWatchLink";
import { SummaryPane } from "@/components/video/SummaryPane";
import { AiLanguagePicker } from "@/components/ai/AiLanguagePicker";
import { useAiLanguage } from "@/hooks/useAiLanguage";
import { TranscriptInput } from "@/components/video/TranscriptInput";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-provider";
import { Skeleton } from "@/components/ui/skeleton";
import { getPlaylist, listVideos } from "@/lib/firestore/playlists";
import { getAllUserVideoStates, getUserVideoState, saveProgress, setPriority, setWatchedStatus, toggleFavorite, toggleWatchLater } from "@/lib/firestore/userVideoState";
import { deleteNote, getNote, getSummary, saveNote, saveSummary } from "@/lib/firestore/notes";
import { getTranscript, saveTranscript } from "@/lib/firestore/transcripts";
import { generateStarterSummary } from "@/lib/aiSummaryClient";
import { useVideoMoments } from "@/hooks/useVideoMoments";
import { VideoMomentsTab } from "@/components/video/VideoMomentsTab";
import { parseStartSeconds } from "@/lib/bookmarkTime";
import { addVideoBookmark } from "@/lib/firestore/videoBookmarks";
import { generateVideoQuizForCurrentVideo, submitQuizAttempt } from "@/lib/quizClient";
import { getApiErrorCode, getApiErrorMessage } from "@/lib/apiError";
import { useDebouncedCallback } from "@/hooks/useDebouncedCallback";
import { toSummaryHtml } from "@/lib/summaryHtml";
import { calculateProgress, shouldPersistProgress } from "@/lib/watchProgress";
import type { PriorityLevel, QuizQuestion, UserVideoState, Video } from "@/types";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { getBackToPlaylistHref } from "@/lib/watchPage";
import { usePlan } from "@/components/plan/PlanProvider";
import { PlanSuggestions } from "@/components/plan/PlanSuggestions";

export default function VideoPage() {
  return (
    <RequireAuth>
      <VideoPageContent />
    </RequireAuth>
  );
}

function VideoPageContent() {
  const params = useParams<{ videoId: string }>();
  const { mounted, primaryId } = useOfflineRouteParams();
  const videoId = resolveRouteParam(params?.videoId, primaryId);
  const { isOnline } = useConnectivity();
  const searchParams = useSearchParams();
  const router = useRouter();
  const playlistId = searchParams.get("playlist") || "";
  const { user } = useAuth();
  const plan = usePlan();
  const confirm = useConfirm();
  const { language, languageForRequest, setLanguage, languageReady } = useAiLanguage();

  const [playlistVideos, setPlaylistVideos] = React.useState<Video[]>([]);
  const [playlistTitle, setPlaylistTitle] = React.useState<string>("Current playlist");
  const [video, setVideo] = React.useState<Video | null>(null);
  const [state, setState] = React.useState<UserVideoState | null>(null);
  const [playlistStates, setPlaylistStates] = React.useState<Record<string, UserVideoState>>({});
  const [note, setNote] = React.useState("");
  const [noteSaving, setNoteSaving] = React.useState(false);
  const [noteDeleting, setNoteDeleting] = React.useState(false);
  const [summary, setSummary] = React.useState("");
  const [generatingSummary, setGeneratingSummary] = React.useState(false);
  const [transcript, setTranscript] = React.useState("");
  const [transcriptSaving, setTranscriptSaving] = React.useState(false);
  const [activeTab, setActiveTab] = React.useState("summary");
  const [transcriptPrompt, setTranscriptPrompt] = React.useState<string | null>(null);
  const [quizQuestions, setQuizQuestions] = React.useState<QuizQuestion[]>([]);
  const [quizLoading, setQuizLoading] = React.useState(false);
  const [selectedAnswers, setSelectedAnswers] = React.useState<Record<string, string>>({});
  const [quizSubmitted, setQuizSubmitted] = React.useState(false);
  const [quizResult, setQuizResult] = React.useState<{ score: number; total: number } | null>(null);
  const [loading, setLoading] = React.useState(true);
  // ?t=<seconds> from a Saved-page moment: seek there once and keep it out of resume progress.
  const startAtParam = React.useMemo(() => parseStartSeconds(searchParams.get("t")), [searchParams]);
  const [seekTarget, setSeekTarget] = React.useState<number | null>(startAtParam);
  React.useEffect(() => { setSeekTarget(startAtParam); }, [videoId, startAtParam]);
  const [playlistVisible, setPlaylistVisible] = React.useState(true);
  const lastProgressSaveRef = React.useRef(0);
  const previousProgressRef = React.useRef(0);
  const transcriptInputRef = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    const saved = window.localStorage.getItem("videoPlaylistVisible");
    if (saved !== null) setPlaylistVisible(saved === "true");
  }, []);

  React.useEffect(() => {
    window.localStorage.setItem("videoPlaylistVisible", String(playlistVisible));
  }, [playlistVisible]);

  React.useEffect(() => {
    previousProgressRef.current = 0;
    lastProgressSaveRef.current = Date.now();
    // Stay on the Playlist tab when the next video was picked from it.
    setActiveTab((tab) => (tab === "playlist" ? tab : "summary"));
    setTranscriptPrompt(null);
  }, [videoId]);

  const load = React.useCallback(async () => {
    if (!mounted) return;
    if (!user || !playlistId || !videoId) {
      if (user) setLoading(false);
      return;
    }
    setLoading(true);
    let results;
    try {
      results = await Promise.all([
      getPlaylist(playlistId),
      listVideos(playlistId),
      getUserVideoState(user.uid, videoId),
      getAllUserVideoStates(user.uid),
      getNote(user.uid, videoId),
      getSummary(user.uid, videoId),
      getTranscript(user.uid, videoId),
    ]);
    } catch (error: any) {
      toast.error(error?.message || "Failed to load this video.");
      setLoading(false);
      return;
    }
    const [p, vids, s, states, n, sm, tr] = results;
    setPlaylistVideos(vids);
    setPlaylistTitle(p?.title || "Current playlist");
    setVideo(vids.find((v) => v.id === videoId) || null);
    setState(s);
    setPlaylistStates(states);
    setNote(n?.content || "");
    setSummary(sm?.content || "");
    setTranscript(tr?.content || "");
    setLoading(false);
  }, [mounted, user, playlistId, videoId]);

  React.useEffect(() => { load(); }, [load]);

  const debouncedSaveSummary = useDebouncedCallback((id: string, val: string) => {
    if (user) saveSummary(user.uid, id, val);
  }, 900);

  const handleSummaryChange = React.useCallback((nextHtml: string) => {
    setSummary(nextHtml);
    debouncedSaveSummary(videoId, nextHtml);
  }, [debouncedSaveSummary, videoId]);

  async function handleSaveNote() {
    if (!user) return;
    setNoteSaving(true);
    try {
      await saveNote(user.uid, videoId, note);
      toast.success(note.trim() ? "Note saved" : "Note cleared");
    } finally {
      setNoteSaving(false);
    }
  }

  async function handleDeleteNote() {
    if (!user) return;
    setNoteDeleting(true);
    try {
      await deleteNote(user.uid, videoId);
      setNote("");
      toast.success("Note deleted");
    } finally {
      setNoteDeleting(false);
    }
  }

  async function handleSaveTranscript() {
    if (!user) return;
    setTranscriptSaving(true);
    try {
      await saveTranscript(user.uid, videoId, transcript);
      setTranscriptPrompt(null);
      toast.success(transcript.trim() ? "Transcript saved" : "Transcript cleared");
    } finally {
      setTranscriptSaving(false);
    }
  }

  function revealTranscriptPrompt(code: string | undefined, message: string) {
    if (!code?.startsWith("transcript_")) return;
    setTranscriptPrompt(message);
    setActiveTab("transcript");
    window.setTimeout(() => {
      transcriptInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      transcriptInputRef.current?.focus({ preventScroll: true });
    }, 50);
  }

  async function handleGenerateSummary() {
    if (!user || !video || generatingSummary || !languageReady) return;
    if (summary.trim() && !(await confirm({
      title: "Replace summary?",
      description: "Replace your current summary with an AI-generated starter draft? This can't be undone.",
      confirmLabel: "Replace",
      tone: "warning",
    }))) {
      return;
    }
    setGeneratingSummary(true);
    try {
      const idToken = await user.getIdToken();
      const draft = await generateStarterSummary(idToken, {
        language: languageForRequest,
        youtubeVideoId: video.youtubeVideoId || "",
        manualTranscript: transcript,
      });
      const draftHtml = toSummaryHtml(draft);
      setSummary(draftHtml);
      await saveSummary(user.uid, videoId, draftHtml);
      toast.success("Starter summary generated — feel free to edit it.");
    } catch (error) {
      const message = getApiErrorMessage(error, "Couldn't generate a summary right now.");
      toast.error(message);
      revealTranscriptPrompt(getApiErrorCode(error), message);
    } finally {
      setGeneratingSummary(false);
    }
  }

  async function handleGenerateQuiz() {
    if (!user || !video || quizLoading || !languageReady) return;
    setQuizLoading(true);
    try {
      const idToken = await user.getIdToken();
      const response = await generateVideoQuizForCurrentVideo(idToken, {
        language: languageForRequest,
        youtubeVideoId: video.youtubeVideoId || "",
        manualTranscript: transcript,
        videoId,
        playlistId,
        title: video.title,
        description: video.description || "",
        summary: summary || null,
      });
      setQuizQuestions(response.questions || []);
      setSelectedAnswers({});
      setQuizSubmitted(false);
      setQuizResult(null);
      if (!response.questions?.length) {
        toast.error("No quiz questions were generated.");
      }
    } catch (error) {
      const message = getApiErrorMessage(error, "Couldn't generate a quiz right now.");
      toast.error(message);
      revealTranscriptPrompt(getApiErrorCode(error), message);
    } finally {
      setQuizLoading(false);
    }
  }

  async function handleQuizSubmit() {
    if (quizQuestions.length === 0 || !user || !video) return;
    const total = quizQuestions.length;
    const score = quizQuestions.reduce((count, question) => {
      return count + (selectedAnswers[question.id] === question.correctOptionId ? 1 : 0);
    }, 0);
    setQuizResult({ score, total });
    setQuizSubmitted(true);

    await submitQuizAttempt(user, {
      videoId: video.id,
      categoryId: video.categoryId || undefined,
      playlistId,
      source: "shared",
      score,
      totalQuestions: total,
      questions: quizQuestions,
      selectedAnswers,
    });
  }

  const index = playlistVideos.findIndex((v) => v.id === videoId);
  const prev = index > 0 ? playlistVideos[index - 1] : null;
  const next = index >= 0 && index < playlistVideos.length - 1 ? playlistVideos[index + 1] : null;
  // Keyboard: Shift+N / Shift+P go to the next / previous video of the playlist.
  useShortcutHandler("video.next", next ? () => router.push(`/video/${next.id}?playlist=${playlistId}`) : null);
  useShortcutHandler("video.prev", prev ? () => router.push(`/video/${prev.id}?playlist=${playlistId}`) : null);
  const backToPlaylistHref = getBackToPlaylistHref(playlistId, null);
  const watch = useWatchLink(video?.videoUrl || "", video?.youtubeVideoId, state?.status === "completed" ? 0 : state?.currentPositionSeconds || 0);

  async function handleProgress(cur: number, dur: number, force = false) {
    if (!user || !video) return;
    const snapshot = calculateProgress(cur, dur);
    const shouldPersist = force || shouldPersistProgress({
      currentSeconds: cur,
      durationSeconds: dur,
      lastSavedAt: lastProgressSaveRef.current,
      now: Date.now(),
      previousSeconds: previousProgressRef.current,
    });

    setState((s) => ({
      ...(s as UserVideoState),
      currentPositionSeconds: snapshot.currentSeconds,
      watchedPercentage: snapshot.percent,
      status: s?.status === "completed" ? "completed" : (snapshot.percent > 0 ? "in_progress" : "not_started"),
    }));

    // Nothing worth persisting yet (player hasn't actually started).
    if (!shouldPersist || cur <= 0) return;

    await saveProgress(user.uid, video.id, video.playlistId, cur, snapshot.percent);
    lastProgressSaveRef.current = Date.now();
    previousProgressRef.current = cur;
  }

  async function handleEnded(cur: number, dur: number) {
    if (!user || !video) return;
    const finalSeconds = Number.isFinite(cur) && cur > 0 ? cur : dur;
    await saveProgress(user.uid, video.id, video.playlistId, finalSeconds, 100);
    lastProgressSaveRef.current = Date.now();
    previousProgressRef.current = finalSeconds;
    setState((s) => ({ ...(s as UserVideoState), status: "completed", currentPositionSeconds: finalSeconds, watchedPercentage: 100 }));
    toast.success("Nice work — video completed!");
    plan.emit({
      type: "video-completed",
      categoryId: video.categoryId ?? undefined,
      videoId: video.id,
      videoTitle: video.title,
    });
  }

  async function handleToggleFavorite() {
    if (!user || !video) return;
    const nextVal = !state?.isFavorite;
    await toggleFavorite(user.uid, video.id, video.playlistId, nextVal);
    setState((s) => ({ ...(s as UserVideoState), isFavorite: nextVal }));
  }

  async function handleToggleWatchLater() {
    if (!user || !video) return;
    const nextVal = !state?.isWatchLater;
    await toggleWatchLater(user.uid, video.id, video.playlistId, nextVal);
    setState((s) => ({ ...(s as UserVideoState), isWatchLater: nextVal }));
    toast.success(nextVal ? "Added to Watch Later" : "Removed from Watch Later");
  }

  async function handleSetPriority(p: PriorityLevel) {
    if (!user || !video) return;
    await setPriority(user.uid, video.id, video.playlistId, p);
    setState((s) => ({ ...(s as UserVideoState), priority: p }));
  }

  async function handleToggleWatched() {
    if (!user || !video) return;
    const nextVal = state?.status !== "completed";
    await setWatchedStatus(user.uid, video.id, video.playlistId, nextVal);
    setState((s) => ({ ...(s as UserVideoState), status: nextVal ? "completed" : "not_started", watchedPercentage: nextVal ? 100 : 0 }));
    if (nextVal) {
      plan.emit({
        type: "video-completed",
        categoryId: video.categoryId ?? undefined,
        videoId: video.id,
        videoTitle: video.title,
      });
    }
  }

  const moments = useVideoMoments({
    uid: user?.uid,
    videoId,
    playlistId,
    fallbackSeconds: seekTarget ?? state?.currentPositionSeconds ?? 0,
    durationSeconds: video?.durationSeconds ?? null,
  });

  async function handleAddMoment(seconds: number, label: string) {
    if (!user || !video) return;
    await addVideoBookmark(user.uid, { videoId: video.id, seconds, label, playlistId: playlistId || null });
  }

  if (!mounted || loading) {
    return (
      <AppShell>
        <Page width="content">
          <Skeleton className="aspect-video w-full rounded-lg" />
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-10 w-full" />
        </Page>
      </AppShell>
    );
  }

  if (!video) {
    return (
      <AppShell>
        <Page width="narrow" className="py-12 text-center">
          <p className="font-display text-lg font-medium">
            {isOnline ? "Video not found." : "This video is not available offline yet"}
          </p>
          {!isOnline && (
            <p className="text-sm text-muted-foreground">
              Open this video while connected so its details and notes are saved on this device.
            </p>
          )}
          <Button asChild variant="outline" size="sm">
            <Link href={playlistId ? `/playlists/${playlistId}` : "/library"}>Back to Library</Link>
          </Button>
        </Page>
      </AppShell>
    );
  }

  const playlistItems = playlistVideos;

  const playlist = playlistVideos.length > 0 ? (
    <PlaylistSidebar
      videos={playlistItems}
      currentVideoId={video.id}
      playlistId={playlistId}
      title={playlistTitle}
      watchStates={{ ...playlistStates, ...(state ? { [video.id]: state } : {}) }}
    />
  ) : null;

  return (
    <AppShell>
      <PlanSuggestions max={1} className="mx-auto mb-2 max-w-4xl" />
      <WatchLayout
        backHref={backToPlaylistHref}
        stickyPlayer={!!video.youtubeVideoId}
        player={
          isOnline ? (
            <VideoPlayer
              youtubeVideoId={video.youtubeVideoId}
              videoUrl={video.videoUrl}
              startSeconds={seekTarget ?? (state?.status === "completed" ? 0 : state?.currentPositionSeconds || 0)}
              className="max-md:rounded-none xl:max-h-[72vh]"
              onProgress={handleProgress}
              onPause={handleProgress}
              onEnded={handleEnded}
            />
          ) : (
            <OfflineVideoPlaceholder
              title={video.title}
              positionSeconds={seekTarget ?? state?.currentPositionSeconds ?? 0}
            />
          )
        }
        title={<CollapsibleTitle key={video.id} title={video.title} />}
        durationSeconds={video.durationSeconds}
        percent={state?.watchedPercentage || 0}
        completed={state?.status === "completed"}
        navigation={
          <VideoNavigation
            hasPrevious={!!prev}
            hasNext={!!next}
            onPrevious={() => prev && router.push(`/video/${prev.id}?playlist=${playlistId}`)}
            onNext={() => next && router.push(`/video/${next.id}?playlist=${playlistId}`)}
          />
        }
        actions={
          <VideoActionsBar
            isFavorite={!!state?.isFavorite}
            isWatchLater={!!state?.isWatchLater}
            priority={state?.priority || null}
            isCompleted={state?.status === "completed"}
            watch={watch}
            onToggleFavorite={handleToggleFavorite}
            onToggleWatchLater={handleToggleWatchLater}
            onSetPriority={handleSetPriority}
            onToggleWatched={handleToggleWatched}
          />
        }
        activeTab={activeTab}
        onTabChange={setActiveTab}
        playlist={playlist}
        playlistLabel={`${index + 1}/${playlistVideos.length}`}
        playlistVisible={playlistVisible}
        onTogglePlaylist={() => setPlaylistVisible((value) => !value)}
        tabs={[
          {
            value: "summary",
            label: "Summary",
            content: (
              <>
                <SummaryPane
                  key={videoId}
                  defaultMode="preview"
                  showModeLabel={false}
                  toolbarActions={
                    <div className="ml-auto inline-flex h-6 shrink-0 items-center gap-1">
                      <OfflineGuard reason="AI summary needs an internet connection">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-6 gap-1.5 border-border px-2 text-xs"
                          onClick={handleGenerateSummary}
                          loading={generatingSummary}
                          loadingText="Generating…"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          AI Summary
                        </Button>
                      </OfflineGuard>
                      <div className="border-l border-border pl-1">
                        <AiLanguagePicker
                          compact
                          value={language}
                          onChange={setLanguage}
                          disabled={!languageReady || generatingSummary}
                        />
                      </div>
                    </div>
                  }
                  value={summary}
                  onChange={handleSummaryChange}
                  placeholder="Write your own summary of this video's key ideas…"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Autosaves as you type. Only visible to you (and admins). AI uses this video&apos;s transcript
                  (YouTube captions, or one you provide) to draft a summary, key points, and topics.
                </p>
              </>
            ),
          },
          ...((!video?.youtubeVideoId || transcriptPrompt !== null)
            ? [{
                value: "transcript",
                label: "Transcript",
                className: "space-y-3",
                content: (
                  <>
                  {transcriptPrompt !== null && (
                    <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
                      {transcriptPrompt}
                    </p>
                  )}
                  <TranscriptInput
                    value={transcript}
                    onChange={setTranscript}
                    onSave={handleSaveTranscript}
                    saving={transcriptSaving}
                    textareaRef={transcriptInputRef}
                  />
                  </>
                ),
              }]
            : []),
          {
            value: "notes",
            label: "Notes",
            content: (
              <>
                <div className="space-y-3">
                  <SummaryPane
                      key={videoId}
                      defaultMode="preview"
                    noun="note"
                    value={note}
                    onChange={setNote}
                    placeholder="Take notes while you watch…"
                    emptyHint="No note yet. Write one in the editor."
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={handleSaveNote} size="sm" loading={noteSaving} loadingText={note.trim() ? "Saving…" : "Clearing…"}>
                      {note.trim() ? "Save note" : "Clear note"}
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleDeleteNote} disabled={!note.trim()} loading={noteDeleting} loadingText="Deleting…">
                      Delete note
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">Private to you. Not included in shared or public video pages.</p>
                </div>
              </>
            ),
          },
          {
            value: "quiz",
            label: "Quiz",
            className: "space-y-4",
            content: (
              <>
                <div className="flex items-center justify-between gap-3">
                  <AiLanguagePicker value={language} onChange={setLanguage} disabled={!languageReady || quizLoading} />
                  <OfflineGuard reason="Generating a quiz needs an internet connection">
                    <Button variant="outline" size="sm" onClick={handleGenerateQuiz} disabled={!languageReady} loading={quizLoading} loadingText="Generating…">
                      {quizQuestions.length ? "Generate a new quiz" : "Generate quiz"}
                    </Button>
                  </OfflineGuard>
                </div>

                {quizQuestions.length === 0 ? (
                  <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
                    No quiz generated yet. Generate one from this video to test your understanding.
                  </div>
                ) : (
                  <div className="space-y-5">
                    {quizQuestions.map((question, index) => {
                      const selected = selectedAnswers[question.id];
                      return (
                        <div key={question.id} className="rounded-lg border border-border p-4">
                          <p className="mb-3 font-medium">{index + 1}. {question.prompt}</p>
                          <div className="space-y-2">
                            {question.options.map((option) => {
                              const isCorrect = option.id === question.correctOptionId;
                              const isSelected = selected === option.id;
                              const showCorrect = quizSubmitted && isCorrect;
                              const showWrong = quizSubmitted && isSelected && !isCorrect;
                              return (
                                <label
                                  key={option.id}
                                  className={[
                                    "flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm transition",
                                    showCorrect ? "border-emerald-500 bg-emerald-50 text-emerald-900" : "",
                                    showWrong ? "border-red-500 bg-red-50 text-red-900" : "",
                                    !quizSubmitted && isSelected ? "border-primary bg-accent/5" : "border-border",
                                  ].join(" ")}
                                >
                                  <input
                                    type="radio"
                                    name={question.id}
                                    checked={selected === option.id}
                                    onChange={() => setSelectedAnswers((current) => ({ ...current, [question.id]: option.id }))}
                                    disabled={quizSubmitted}
                                    className="mt-1"
                                  />
                                  <span>{option.text}</span>
                                </label>
                              );
                            })}
                          </div>
                          {quizSubmitted && (
                            <p className="mt-3 text-sm text-muted-foreground">
                              <span className="font-medium text-foreground">Explanation:</span> {question.explanation}
                            </p>
                          )}
                        </div>
                      );
                    })}

                    {!quizSubmitted ? (
                      <Button onClick={handleQuizSubmit} className="w-full sm:w-auto">Submit quiz</Button>
                    ) : quizResult ? (
                      <div className="rounded-md border border-border bg-muted/40 p-3 text-sm">
                        Result: {quizResult.score} / {quizResult.total} correct
                      </div>
                    ) : null}
                  </div>
                )}
              </>
            ),
          },
          {
            value: "bookmarks",
            label: "Bookmarks",
            className: "space-y-3",
            content: (
              <VideoMomentsTab
                moments={moments.moments}
                saving={moments.saving}
                justAddedId={moments.justAddedId}
                fallbackHrefFor={(seconds) => `/video/${video.id}?playlist=${encodeURIComponent(playlistId)}&t=${seconds}`}
                onBookmarkNow={() => { void moments.bookmarkNow(); }}
                onAddManual={handleAddMoment}
                onRename={moments.rename}
                onRemove={(id) => { void moments.remove(id); }}
              />
            ),
          },
        ]}
      />
    </AppShell>
  );
}
