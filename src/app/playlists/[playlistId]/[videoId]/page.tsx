"use client";

import { MobileMenuButton } from "@/components/layout/MobileMenuButton";
import { Page } from "@/components/layout/PageHeader";
import * as React from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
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
import { Lock, Sparkles } from "lucide-react";
import {
  getPersonalPlaylist, getPersonalVideo, listPersonalVideos, savePersonalVideoProgress, setPersonalVideoPriority,
  setPersonalVideoWatched, togglePersonalVideoFavorite, togglePersonalVideoWatchLater,
} from "@/lib/firestore/personalPlaylists";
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
import type { PersonalVideo, PriorityLevel, QuizQuestion } from "@/types";
import { toast } from "sonner";
import { SharedBadge } from "@/components/share/SharedBadge";
import { ShareDialog } from "@/components/share/ShareDialog";
import { useMyShares } from "@/components/share/MySharesProvider";
import { trackLearningEvent } from "@/lib/analytics";
import { usePlan } from "@/components/plan/PlanProvider";
import { PlanSuggestions } from "@/components/plan/PlanSuggestions";

// Personal videos reuse the notes/summaries collections but namespace the
// doc id with a "p_" prefix so they can never collide with a shared-library
// video's notes, even though both are keyed by videoId under the same user.
const noteKey = (videoId: string) => `p_${videoId}`;

export default function PersonalVideoPage() {
  return (
    <RequireAuth>
      <PersonalVideoContent />
    </RequireAuth>
  );
}

function PersonalVideoContent() {
  const params = useParams<{ playlistId: string; videoId: string }>();
  const { mounted, primaryId, secondaryId } = useOfflineRouteParams();
  const playlistId = resolveRouteParam(params?.playlistId, primaryId);
  const videoId = resolveRouteParam(params?.videoId, secondaryId);
  const { isOnline } = useConnectivity();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const plan = usePlan();
  const confirm = useConfirm();
  const { language, languageForRequest, setLanguage, languageReady } = useAiLanguage();
  const { getShare } = useMyShares();
  const ownerId = user?.uid || "";
  const autoPlayRequested = searchParams.get("autoplay") === "1";

  const [video, setVideo] = React.useState<PersonalVideo | null>(null);
  const [playlistVideos, setPlaylistVideos] = React.useState<PersonalVideo[]>([]);
  const [playlistTitle, setPlaylistTitle] = React.useState<string>("Current playlist");
  const [autoPlay, setAutoPlay] = React.useState(false);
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
  const [shareOpen, setShareOpen] = React.useState(false);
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
    if (!ownerId || !playlistId || !videoId) {
      if (ownerId) setLoading(false);
      return;
    }
    setLoading(true);
    let results;
    try {
      results = await Promise.all([
        getPersonalVideo(ownerId, playlistId, videoId),
        listPersonalVideos(ownerId, playlistId),
        getNote(ownerId, noteKey(videoId)),
        getSummary(ownerId, noteKey(videoId)),
        getPersonalPlaylist(ownerId, playlistId),
        getTranscript(ownerId, noteKey(videoId)),
      ]);
    } catch (error: unknown) {
      toast.error(error instanceof Error && error.message ? error.message : "Failed to load this video.");
      setLoading(false);
      return;
    }
    const [v, vids, n, sm, pl, tr] = results;
    setVideo(v);
    setPlaylistVideos(vids);
    setPlaylistTitle(pl?.title || "Current playlist");
    setNote(n?.content || "");
    setSummary(sm?.content || "");
    setAutoPlay(!!pl?.autoPlay);
    setTranscript(tr?.content || "");
    setLoading(false);
  }, [mounted, ownerId, playlistId, videoId]);

  React.useEffect(() => { load(); }, [load]);

  async function handleSaveTranscript() {
    if (!ownerId) return;
    setTranscriptSaving(true);
    try {
      await saveTranscript(ownerId, noteKey(videoId), transcript);
      setTranscriptPrompt(null);
      toast.success(transcript.trim() ? "Transcript saved" : "Transcript cleared");
    } finally {
      setTranscriptSaving(false);
    }
  }

  const debouncedSaveSummary = useDebouncedCallback((id: string, val: string) => {
    if (ownerId) saveSummary(ownerId, noteKey(id), val);
  }, 900);

  const handleSummaryChange = React.useCallback((nextHtml: string) => {
    setSummary(nextHtml);
    debouncedSaveSummary(videoId, nextHtml);
  }, [debouncedSaveSummary, videoId]);

  async function handleSaveNote() {
    if (!ownerId) return;
    setNoteSaving(true);
    try {
      await saveNote(ownerId, noteKey(videoId), note);
      toast.success(note.trim() ? "Note saved" : "Note cleared");
    } finally {
      setNoteSaving(false);
    }
  }

  async function handleDeleteNote() {
    if (!ownerId) return;
    setNoteDeleting(true);
    try {
      await deleteNote(ownerId, noteKey(videoId));
      setNote("");
      toast.success("Note deleted");
    } finally {
      setNoteDeleting(false);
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
        ownerId: user.uid,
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
    if (!user || !video || quizQuestions.length === 0) return;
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
      source: "personal",
      score,
      totalQuestions: total,
      questions: quizQuestions,
      selectedAnswers,
    });
  }

  const moments = useVideoMoments({
    uid: user?.uid,
    videoId,
    playlistId,
    fallbackSeconds: seekTarget ?? video?.currentPositionSeconds ?? 0,
    durationSeconds: video?.durationSeconds ?? null,
  });

  async function handleAddMoment(seconds: number, label: string) {
    if (!user || !video) return;
    await addVideoBookmark(user.uid, { videoId: video.id, seconds, label, playlistId });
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
      await saveSummary(ownerId, noteKey(videoId), draftHtml);
      toast.success("Starter summary generated — feel free to edit it.");
    } catch (error) {
      const message = getApiErrorMessage(error, "Couldn't generate a summary right now.");
      toast.error(message);
      revealTranscriptPrompt(getApiErrorCode(error), message);
    } finally {
      setGeneratingSummary(false);
    }
  }

  const index = playlistVideos.findIndex((v) => v.id === videoId);
  const prev = index > 0 ? playlistVideos[index - 1] : null;
  const next = index >= 0 && index < playlistVideos.length - 1 ? playlistVideos[index + 1] : null;
  // Keyboard: Shift+N / Shift+P go to the next / previous video of the playlist.
  useShortcutHandler("video.next", next ? () => router.push(`/playlists/${playlistId}/${next.id}`) : null);
  useShortcutHandler("video.prev", prev ? () => router.push(`/playlists/${playlistId}/${prev.id}`) : null);
  const backToPlaylistHref = `/playlists/${playlistId}`;
  const watch = useWatchLink(video?.videoUrl || "", video?.youtubeVideoId, video?.status === "completed" ? 0 : video?.currentPositionSeconds || 0);

  async function handleProgress(cur: number, dur: number, force = false) {
    if (!ownerId || !video) return;
    const snapshot = calculateProgress(cur, dur);
    const shouldPersist = force || shouldPersistProgress({
      currentSeconds: cur,
      durationSeconds: dur,
      lastSavedAt: lastProgressSaveRef.current,
      now: Date.now(),
      previousSeconds: previousProgressRef.current,
    });

    setVideo((v) => (v ? {
      ...v,
      currentPositionSeconds: snapshot.currentSeconds,
      watchedPercentage: snapshot.percent,
      status: v.status === "completed" ? "completed" : (snapshot.percent > 0 ? "in_progress" : "not_started"),
    } : v));

    // Nothing worth persisting yet (player hasn't actually started).
    if (!shouldPersist || cur <= 0) return;

    await savePersonalVideoProgress(ownerId, playlistId, video.id, cur, snapshot.percent);
    lastProgressSaveRef.current = Date.now();
    previousProgressRef.current = cur;
  }

  async function handleEnded(cur: number, dur: number) {
    if (!ownerId || !video) return;
    const finalSeconds = Number.isFinite(cur) && cur > 0 ? cur : dur;
    await savePersonalVideoProgress(ownerId, playlistId, video.id, finalSeconds, 100);
    lastProgressSaveRef.current = Date.now();
    previousProgressRef.current = finalSeconds;
    setVideo((v) => (v ? { ...v, status: "completed", currentPositionSeconds: finalSeconds, watchedPercentage: 100 } : v));
    if (user) {
      void trackLearningEvent(user.uid, "video_completed", { videoId: video.id, playlistId });
      plan.emit({
        type: "video-completed",
        categoryId: video.categoryId ?? undefined,
        videoId: video.id,
        videoTitle: video.title,
      });
    }

    if (autoPlay && next) {
      toast.success(`Completed. Starting "${next.title}" next.`);
      router.push(`/playlists/${playlistId}/${next.id}?autoplay=1`);
    } else {
      toast.success("Nice work — video completed!");
    }
  }

  async function handleToggleFavorite() {
    if (!ownerId || !video) return;
    const nextVal = !video.isFavorite;
    await togglePersonalVideoFavorite(ownerId, playlistId, video.id, nextVal);
    setVideo((v) => (v ? { ...v, isFavorite: nextVal } : v));
  }

  async function handleToggleWatchLater() {
    if (!ownerId || !video) return;
    const nextVal = !video.isWatchLater;
    await togglePersonalVideoWatchLater(ownerId, playlistId, video.id, nextVal);
    setVideo((v) => (v ? { ...v, isWatchLater: nextVal } : v));
  }

  async function handleSetPriority(p: PriorityLevel) {
    if (!ownerId || !video) return;
    await setPersonalVideoPriority(ownerId, playlistId, video.id, p);
    setVideo((v) => (v ? { ...v, priority: p } : v));
  }

  async function handleToggleWatched() {
    if (!ownerId || !video) return;
    const nextVal = video.status !== "completed";
    await setPersonalVideoWatched(ownerId, playlistId, video.id, nextVal);
    setVideo((v) => (v ? { ...v, status: nextVal ? "completed" : "not_started", watchedPercentage: nextVal ? 100 : 0 } : v));
    if (nextVal && user) {
      plan.emit({
        type: "video-completed",
        categoryId: video.categoryId ?? undefined,
        videoId: video.id,
        videoTitle: video.title,
      });
    }
  }

  if (!mounted || loading) {
    return (
      <AppShell>
      <MobileMenuButton className="mb-1" />
        <Page width="content">
          <Skeleton className="aspect-video w-full rounded-lg" />
          <Skeleton className="h-6 w-1/2" />
        </Page>
      </AppShell>
    );
  }

  if (!video) {
    return (
      <AppShell>
      <MobileMenuButton className="mb-1" />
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
            <Link href={backToPlaylistHref}>Back to Playlist</Link>
          </Button>
        </Page>
      </AppShell>
    );
  }

  // The list was loaded once; show the current video's live progress in it.
  const playlistItems = playlistVideos.map((item) => (item.id === video.id ? video : item));

  const playlist = playlistVideos.length > 0 ? (
    <PlaylistSidebar
      videos={playlistItems}
      currentVideoId={video.id}
      playlistId={playlistId}
      personal
      title={playlistTitle}
    />
  ) : null;
  const videoShare = getShare("video", video.id);

  return (
    <AppShell>
      <MobileMenuButton className="mb-1" />
      <PlanSuggestions max={1} className="mx-auto mb-2 max-w-4xl" />
      <WatchLayout
        backHref={backToPlaylistHref}
        stickyPlayer={!!video.youtubeVideoId || video.platform === "google_drive"}
        player={
          isOnline ? (
            <VideoPlayer
              youtubeVideoId={video.youtubeVideoId}
              videoUrl={video.videoUrl}
              platform={video.platform}
              driveFileId={video.driveFileId}
              driveConnectionId={video.driveConnectionId}
              startSeconds={seekTarget ?? (video.status === "completed" ? 0 : video.currentPositionSeconds || 0)}
              autoPlay={autoPlayRequested}
              className="max-md:rounded-none xl:max-h-[72vh]"
              onProgress={handleProgress}
              onPause={handleProgress}
              onEnded={handleEnded}
            />
          ) : (
            <OfflineVideoPlaceholder
              title={video.title}
              positionSeconds={seekTarget ?? video.currentPositionSeconds ?? 0}
            />
          )
        }
        title={
          <div className="space-y-1">
            <CollapsibleTitle key={video.id} title={video.title} icon={<Lock className="mt-1.5 h-4 w-4 shrink-0 text-accent" />} />
            <SharedBadge share={videoShare} onClick={() => setShareOpen(true)} />
          </div>
        }
        durationSeconds={video.durationSeconds}
        percent={video.watchedPercentage || 0}
        completed={video.status === "completed"}
        metaNote="Personal video"
        navigation={
          <VideoNavigation
            hasPrevious={!!prev}
            hasNext={!!next}
            onPrevious={() => prev && router.push(`/playlists/${playlistId}/${prev.id}`)}
            onNext={() => next && router.push(`/playlists/${playlistId}/${next.id}`)}
          />
        }
        actions={
          <VideoActionsBar
            isFavorite={video.isFavorite}
            isWatchLater={video.isWatchLater}
            priority={video.priority}
            isCompleted={video.status === "completed"}
            watch={watch}
            onShare={() => setShareOpen(true)}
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
                  toolbarActions={(
                    <div className="ml-auto inline-flex h-6 shrink-0 items-center gap-1">
                      <OfflineGuard reason="AI summary needs an internet connection">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-6 gap-1.5 border-border px-2 text-xs"
                          onClick={handleGenerateSummary}
                          data-tour="w-generate-summary"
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
                  )}
                  value={summary}
                  onChange={handleSummaryChange}
                  placeholder="Write your own summary…"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  AI uses this video&apos;s transcript (YouTube captions, or one you provide) to draft a summary,
                  key points, and topics.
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
                  <p className="text-xs text-muted-foreground">Private to this user. Hidden from any shared or public playlist/video views.</p>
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
                fallbackHrefFor={(seconds) => `/playlists/${playlistId}/${video.id}?t=${seconds}`}
                onBookmarkNow={() => { void moments.bookmarkNow(); }}
                onAddManual={handleAddMoment}
                onRename={moments.rename}
                onRemove={(id) => { void moments.remove(id); }}
              />
            ),
          },
        ]}
      />
      <ShareDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        item={{
          type: "video",
          video: {
            id: video.id,
            playlistId,
            title: video.title,
            videoUrl: video.videoUrl,
            thumbnailUrl: video.thumbnailUrl,
            description: video.description,
            categoryId: video.categoryId,
            platform: video.platform,
            durationSeconds: video.durationSeconds,
            ownerId: video.ownerId,
          },
        }}
      />
    </AppShell>
  );
}
