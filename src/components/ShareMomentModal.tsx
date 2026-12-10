import {
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

import { differenceInCalendarDays } from "date-fns";
import { toPng } from "html-to-image";
import { Check, Copy, Download, Share2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { shareToSocial } from "@/utils/shareToSocial";
import { supabase } from "@/supabaseClient";

type WellnessStats = {
  moodAverage: number;
  happiestDay: string;
  streak: number;
  bestStreak: number;
  wellnessScore: number;
  meditationMinutes: number;
  journalEntries: number;
  wellnessStatus: string;
  summary: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
};

type ProfileResponse = {
  displayName: string;
  stats: WellnessStats;
};

type DatedRecord = { created_at: string };

function toSafeNumber(value: number | null | undefined): number {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? Math.max(0, numericValue) : 0;
}

function getActivityStreaks(records: DatedRecord[]) {
  const days = [...new Set(
    records.map(({ created_at }) => new Date(created_at).setHours(0, 0, 0, 0)),
  )].filter(Number.isFinite).sort((a, b) => a - b);

  let streak = 0;
  let bestStreak = 0;
  for (let index = 0; index < days.length; index++) {
    const consecutive = index > 0 && differenceInCalendarDays(days[index], days[index - 1]) === 1;
    streak = consecutive ? streak + 1 : 1;
    bestStreak = Math.max(bestStreak, streak);
  }

  const daysSinceLastActivity = differenceInCalendarDays(new Date(), days[days.length - 1]);
  return { streak: daysSinceLastActivity === 0 || daysSinceLastActivity === 1 ? streak : 0, bestStreak };
}

async function fetchProfileAndStats(): Promise<ProfileResponse> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in to load your wellness card.");

  const [profile, moods, journals, meditation, score] = await Promise.all([
    supabase.from("profiles").select("full_name").single(),
    supabase.from("moods").select("energy_level, created_at")
      .eq("user_id", user.id).order("created_at", { ascending: false }),
    supabase.from("journals").select("created_at").eq("user_id", user.id),
    supabase.from("meditation_sessions").select("duration, created_at")
      .eq("user_id", user.id).eq("completed", true),
    supabase.from("wellness_scores").select("final_energy_level")
      .eq("user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);

  if (moods.error || journals.error || meditation.error || score.error) {
    throw new Error("We couldn't load your wellness data. Close and reopen the card to try again.");
  }

  const moodRecords: (DatedRecord & { energy_level: number | null })[] = moods.data;
  const journalRecords: DatedRecord[] = journals.data;
  const meditationRecords: (DatedRecord & { duration: number })[] = meditation.data;
  const scoredMoods = moodRecords.filter(({ energy_level }) => energy_level != null);
  let happiestMood: (typeof scoredMoods)[number] | undefined;
  let moodTotal = 0;
  for (const mood of scoredMoods) {
    moodTotal += mood.energy_level;
    if (!happiestMood || mood.energy_level > happiestMood.energy_level) happiestMood = mood;
  }

  const wellnessScore = Math.min(100, toSafeNumber(score.data?.final_energy_level));
  const activity = [...moodRecords, ...journalRecords, ...meditationRecords];

  return {
    displayName:
      profile.data?.full_name?.trim() ||
      user.user_metadata?.full_name?.trim() ||
      user.user_metadata?.name?.trim() ||
      user.email?.split("@")[0] ||
      "Hiyori Mind",
    stats: {
      ...getActivityStreaks(activity),
      moodAverage: scoredMoods.length ? Math.round(moodTotal / scoredMoods.length) : 0,
      happiestDay: happiestMood
        ? new Date(happiestMood.created_at).toLocaleDateString("en-IN", { weekday: "long" })
        : "—",
      wellnessScore,
      meditationMinutes: meditationRecords.reduce((sum, session) => sum + toSafeNumber(session.duration), 0),
      journalEntries: journalRecords.length,
      wellnessStatus: wellnessScore > 0 ? getMoodLabel(wellnessScore) : "No score yet",
      summary: activity.length
        ? "Taking small, mindful steps toward peace and balance."
        : "Your progress will appear here as you log your activities.",
    },
  };
}

function getMoodLabel(moodAverage: number) {
  if (moodAverage >= 85) return "Thriving";
  if (moodAverage >= 70) return "Improving";
  if (moodAverage >= 50) return "Balanced";
  if (moodAverage >= 30) return "Recovery";
  return "Mindful";
}

function getMoodEmoji(moodAverage: number) {
  if (moodAverage >= 85) return "🥰";
  if (moodAverage >= 70) return "😊";
  if (moodAverage >= 50) return "😌";
  if (moodAverage >= 30) return "😔";
  return "🌱";
}

function formatDate() {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date());
}

function WellnessStatsCard({
  displayName,
  stats,
  cardRef,
  isExport = false,
}: {
  displayName: string;
  stats: WellnessStats;
  cardRef: RefObject<HTMLDivElement>;
  isExport?: boolean;
}) {
  const moodAverage = Math.min(
    100,
    Math.round(toSafeNumber(stats.moodAverage)),
  );

  const wellnessScore = Math.min(
    100,
    Math.round(toSafeNumber(stats.wellnessScore)),
  );

  const longestStreak = Math.round(
    Math.max(
      toSafeNumber(stats.bestStreak),
      toSafeNumber(stats.streak),
    ),
  );

  const meditationMinutes = Math.round(
    toSafeNumber(stats.meditationMinutes),
  );

  const journalEntries = Math.round(
    toSafeNumber(stats.journalEntries),
  );

  const moodLabel =
    stats.wellnessStatus || getMoodLabel(moodAverage);

  return (
    <div
      ref={cardRef}
      style={isExport ? { width: "440px", minWidth: "440px", maxWidth: "440px" } : undefined}
      className={`relative mx-auto overflow-hidden text-white shadow-2xl bg-gradient-to-br from-violet-600 via-purple-500 to-cyan-500 ${
        isExport
          ? "w-[440px] min-w-[440px] max-w-[440px] rounded-[32px] p-5"
          : "w-full max-w-[440px] rounded-[24px] sm:rounded-[32px] p-4 sm:p-5"
      }`}
    >
      <div className="pointer-events-none absolute -right-20 -top-20 h-56 w-56 rounded-full bg-white/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -left-20 h-64 w-64 rounded-full bg-cyan-300/20 blur-3xl" />

      <div className={`relative z-10 ${isExport ? "space-y-5" : "space-y-4 sm:space-y-5"}`}>
        <div className="flex items-start justify-between gap-3 sm:gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs sm:text-sm font-medium text-white/80">Hiyori</p>
            <h2 className="mt-0.5 sm:mt-1 text-xl sm:text-2xl font-bold truncate">My Wellness Journey</h2>
            <p className="mt-0.5 text-xs sm:text-sm text-white/75 truncate">
              Your progress, one day at a time
            </p>
          </div>

          <div className="shrink-0 rounded-2xl bg-white/20 px-2.5 py-1.5 sm:px-3 sm:py-2 text-right backdrop-blur-sm">
            <p className="text-[10px] sm:text-xs text-white/75">Today</p>
            <p className="text-xs font-semibold whitespace-nowrap">{formatDate()}</p>
          </div>
        </div>

        <div className={`flex items-center backdrop-blur-sm ${
          isExport
            ? "gap-4 rounded-3xl bg-white/15 p-4"
            : "gap-3 sm:gap-4 rounded-2xl sm:rounded-3xl bg-white/15 p-3.5 sm:p-4"
        }`}>
          <div className={`shrink-0 flex items-center justify-center rounded-full bg-white shadow-lg ${
            isExport
              ? "h-20 w-20 text-5xl"
              : "h-14 w-14 sm:h-20 sm:w-20 text-3xl sm:text-5xl"
          }`}>
            {getMoodEmoji(moodAverage)}
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-xs sm:text-sm text-white/75">Your wellness status</p>
            <h3 className={`font-bold truncate ${isExport ? "text-2xl" : "text-xl sm:text-2xl"}`}>{moodLabel}</h3>
            <p className="mt-0.5 text-xs sm:text-sm text-white/80 line-clamp-2">
              {stats.summary || "Small steps are still progress."}
            </p>
          </div>
        </div>

        <div className={`bg-white text-slate-900 shadow-xl ${
          isExport
            ? "rounded-3xl p-5"
            : "rounded-2xl sm:rounded-3xl p-4 sm:p-5"
        }`}>
          <div className="grid grid-cols-[auto_1fr] gap-3 sm:gap-5 items-center">
            <div className={`flex flex-col items-center justify-center border-r border-slate-200 ${
              isExport ? "pr-4" : "pr-3 sm:pr-4"
            }`}>
              <div
                className={`flex items-center justify-center rounded-full ${
                  isExport ? "h-28 w-28" : "h-20 w-20 sm:h-28 sm:w-28"
                }`}
                style={{
                  background: `conic-gradient(#7c3aed ${
                    wellnessScore * 3.6
                  }deg, #e9d5ff 0deg)`,
                }}
              >
                <div className={`flex flex-col items-center justify-center rounded-full bg-white ${
                  isExport ? "h-20 w-20" : "h-14 w-14 sm:h-20 sm:w-20"
                }`}>
                  <span className={`font-bold ${isExport ? "text-3xl" : "text-2xl sm:text-3xl"}`}>{wellnessScore}</span>
                  <span className="text-[10px] sm:text-xs text-slate-500">/ 100</span>
                </div>
              </div>

              <p className="mt-2 text-center text-xs sm:text-sm font-semibold whitespace-nowrap">
                Wellness Score
              </p>
            </div>

            <div className={`min-w-0 pl-1 sm:pl-0 ${isExport ? "space-y-4" : "space-y-2.5 sm:space-y-4"}`}>
              <div>
                <p className="text-[11px] sm:text-xs text-slate-500 truncate">😊 Mood Average</p>
                <p className={`font-bold ${isExport ? "text-xl" : "text-base sm:text-xl"}`}>{moodAverage}/100</p>
              </div>

              <div>
                <p className="text-[11px] sm:text-xs text-slate-500 truncate">🔥 Longest Streak</p>
                <p className={`font-bold ${isExport ? "text-xl" : "text-base sm:text-xl"}`}>{longestStreak} days</p>
              </div>

              <div>
                <p className="text-[11px] sm:text-xs text-slate-500 truncate">🧘 Meditation</p>
                <p className={`font-bold ${isExport ? "text-xl" : "text-base sm:text-xl"}`}>{meditationMinutes} min</p>
              </div>
            </div>
          </div>

          <div className={`h-px bg-slate-200 ${isExport ? "my-5" : "my-3.5 sm:my-5"}`} />

          <div className="grid grid-cols-2 gap-2 sm:gap-4">
            <div>
              <p className="text-[11px] sm:text-xs text-slate-500 truncate">📔 Journal Entries</p>
              <p className={`font-bold ${isExport ? "text-lg" : "text-base sm:text-lg"}`}>{journalEntries}</p>
            </div>

            <div>
              <p className="text-[11px] sm:text-xs text-slate-500 truncate">🥰 Happiest Day</p>
              <p className={`font-bold truncate ${isExport ? "text-lg" : "text-base sm:text-lg"}`}>
                {stats.happiestDay}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold truncate">{displayName}</p>
            <p className="text-[10px] sm:text-xs text-white/70">Your zen companion</p>
          </div>

          <p className="text-right text-[11px] sm:text-xs italic text-white/80 shrink-0">
            Small steps.
            <br />
            Real progress. 🌱
          </p>
        </div>
      </div>
    </div>
  );
}

export default function ShareMomentModal({ open, onClose }: Props) {
  const cardRef = useRef<HTMLDivElement>(null);
  const exportCardRef = useRef<HTMLDivElement>(null);

  const [cardData, setCardData] = useState<ProfileResponse | null>(null);
  const [loadError, setLoadError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) {
      setCardData(null);
      setLoadError("");
      return;
    }

    let cancelled = false;

    async function loadData() {
      try {
        const response = await fetchProfileAndStats();

        if (!cancelled) {
          setCardData(response);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Unable to load your wellness card.");
        }
      }
    }

    void loadData();

    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const stats = cardData?.stats;

  async function generateCardImage() {
    const target = exportCardRef.current || cardRef.current;
    if (!target) {
      throw new Error("Wellness card is not ready");
    }

    if (document.fonts?.ready) {
      try {
        await document.fonts.ready;
      } catch {
        // Export with the available fonts if loading fails.
      }
    }

    const width = 440;
    const height = Math.max(target.offsetHeight, target.scrollHeight, 620);

    return toPng(target, {
      cacheBust: true,
      pixelRatio: 2,
      width,
      height,
      canvasWidth: width,
      canvasHeight: height,
      backgroundColor: "#8b5cf6",
      style: {
        transform: "none",
        position: "static",
        left: "auto",
        top: "auto",
        margin: "0",
        width: `${width}px`,
        minWidth: `${width}px`,
        maxWidth: `${width}px`,
        height: `${height}px`,
      },
    });
  }

  async function handleSaveImage() {
    try {
      setExporting(true);
      const imageUrl = await generateCardImage();

      const link = document.createElement("a");
      link.download = "hiyori-wellness-journey.png";
      link.href = imageUrl;
      link.click();
    } catch (err) {
      console.error("Unable to save wellness card:", err);
    } finally {
      setExporting(false);
    }
  }

  async function handleCopyImage() {
    if (!stats) return;
    try {
      setExporting(true);
      const imageUrl = await generateCardImage();
      const blob = await fetch(imageUrl).then((res) => res.blob());

      if (navigator.clipboard && typeof ClipboardItem !== "undefined") {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": blob }),
        ]);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } else {
        await navigator.clipboard.writeText(
          `My Wellness Progress on Hiyori 🌱\nWellness Score: ${stats.wellnessScore}/100\nStreak: ${stats.streak} days\nStatus: ${stats.wellnessStatus}`,
        );
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }
    } catch (err) {
      console.error("Unable to copy wellness image:", err);
    } finally {
      setExporting(false);
    }
  }

  async function handleShare() {
    if (!stats) return;
    try {
      setExporting(true);
      const imageUrl = await generateCardImage();

      const blob = await fetch(imageUrl).then((response) => response.blob());

      const file = new File([blob], "hiyori-wellness-journey.png", {
        type: "image/png",
      });

      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title: "My Wellness Journey 🌱",
          text: "My wellness progress with Hiyori",
          files: [file],
        });
        return;
      }

      await shareToSocial({
        title: "My Wellness Journey 🌱",
        text: `My wellness progress with Hiyori.\n\nWellness Score: ${stats.wellnessScore}/100\nLongest Streak: ${Math.max(
          stats.bestStreak,
          stats.streak,
        )} days`,
        imageUrl,
      });
    } catch (err) {
      console.error("Unable to share wellness card:", err);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 backdrop-blur-sm sm:p-6">
      <div className="flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-[32px] border bg-background shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b px-4 py-4 sm:px-8 sm:py-5">
          <div>
            <p className="text-sm font-medium text-primary">Hiyori Wellness</p>
            <h1 className="text-2xl font-bold sm:text-3xl">Share My Progress</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Your wellness journey, beautifully captured.
            </p>
          </div>

          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            className="rounded-full text-xl h-10 w-10 p-0"
            aria-label="Close share progress modal"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>

        {/* Scrollable content */}
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 pb-6 sm:px-8 sm:py-6 sm:pb-8">
          {!cardData && (
            <div className="rounded-3xl border bg-muted/30 p-8 text-center">
              <p role={loadError ? "alert" : "status"} className="text-sm text-muted-foreground">
                {loadError || "Preparing your wellness card..."}
              </p>
            </div>
          )}

          {cardData && (
            <div className="space-y-6">
              <div className="rounded-3xl border bg-muted/20 p-2.5 sm:p-5">
                <div className="mb-4">
                  <h2 className="text-lg font-bold">Your Wellness Card</h2>
                  <p className="text-sm text-muted-foreground">
                    Automatically generated from your progress.
                  </p>
                </div>

                <WellnessStatsCard
                  displayName={cardData.displayName}
                  stats={cardData.stats}
                  cardRef={cardRef}
                  isExport={false}
                />
              </div>

              <div className="rounded-3xl border bg-card p-5 text-center">
                <p className="text-sm text-muted-foreground">
                  No typing required. Your card uses your saved wellness data automatically.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <Button
                  type="button"
                  onClick={handleShare}
                  disabled={exporting}
                  className="h-12 rounded-2xl bg-gradient-to-r from-violet-600 to-cyan-500 text-sm font-semibold text-white hover:from-violet-700 hover:to-cyan-600 shadow-md"
                >
                  <Share2 className="mr-2 h-4 w-4" />
                  {exporting ? "Preparing..." : "Share Card"}
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCopyImage}
                  disabled={exporting}
                  className="h-12 rounded-2xl text-sm font-semibold"
                >
                  {copied ? (
                    <>
                      <Check className="mr-2 h-4 w-4 text-emerald-500" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="mr-2 h-4 w-4" />
                      Copy Image
                    </>
                  )}
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSaveImage}
                  disabled={exporting}
                  className="h-12 rounded-2xl text-sm font-semibold"
                >
                  <Download className="mr-2 h-4 w-4" />
                  Save PNG
                </Button>
              </div>

              <p className="text-center text-xs text-muted-foreground">
                Share your progress whenever you feel proud of it. 💜
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Hidden export card with fixed canonical dimensions for pristine PNG/Share generation */}
      <div
        aria-hidden="true"
        style={{
          position: "fixed",
          left: "-9999px",
          top: "0",
          width: "440px",
          minWidth: "440px",
          maxWidth: "440px",
          overflow: "visible",
          pointerEvents: "none",
          zIndex: -100,
          opacity: 1,
        }}
      >
        {cardData && (
          <WellnessStatsCard
            displayName={cardData.displayName}
            stats={cardData.stats}
            cardRef={exportCardRef}
            isExport={true}
          />
        )}
      </div>
    </div>
  );
}
