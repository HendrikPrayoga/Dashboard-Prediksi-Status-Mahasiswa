"use client";

import Papa from "papaparse";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import styles from "./analytics-dashboard.module.css";

type DataValue = string | number | null;
type StudentRow = Record<string, DataValue>;

type MetricCardProps = {
  title: string;
  value: number;
  decimals?: number;
  suffix?: string;
  note: string;
};

type TargetCount = {
  name: string;
  value: number;
};

type AgeBand = {
  band: string;
  students: number;
};

type CourseStat = {
  course: string;
  total: number;
  dropoutCount: number;
  dropoutRate: number;
};

type SemesterPerformance = {
  target: string;
  sem1: number;
  sem2: number;
};

type PresetMode =
  | "balanced"
  | "risk-watch"
  | "success-lens"
  | "mature-cohort"
  | "custom";

type PresetKey = Exclude<PresetMode, "custom">;

type PresetConfig = {
  label: string;
  blurb: string;
  targets: string[];
  minAge: number;
  courseLimit: number;
};

const TARGET_COL = "Target";
const AGE_COL = "Age at enrollment";
const COURSE_COL = "Course";
const ADMISSION_COL = "Admission grade";
const TUITION_COL = "Tuition fees up to date";
const SEM1_GRADE_COL = "Curricular units 1st sem (grade)";
const SEM2_GRADE_COL = "Curricular units 2nd sem (grade)";

const PRESET_ORDER: PresetKey[] = [
  "balanced",
  "risk-watch",
  "success-lens",
  "mature-cohort",
];

const palette = [
  "#0f766e",
  "#ff6b4a",
  "#f4b63d",
  "#1f3a8a",
  "#2f855a",
  "#14532d",
];

const cleanHeader = (header: string): string =>
  header.replace(/\t/g, "").replace(/\s+/g, " ").trim();

const toLabel = (value: DataValue): string => String(value ?? "").trim();

const toNumber = (value: DataValue): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    const normalized = value.trim().replace(",", ".");
    if (!normalized) {
      return null;
    }

    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
};

const average = (values: number[]): number => {
  if (!values.length) {
    return 0;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
};

const clampNumber = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

function AnimatedCounter({
  value,
  decimals = 0,
  suffix = "",
}: {
  value: number;
  decimals?: number;
  suffix?: string;
}) {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    const duration = 850;
    const start = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - (1 - progress) * (1 - progress);
      setDisplay(value * eased);

      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [value]);

  return (
    <span>
      {display.toLocaleString("id-ID", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}
      {suffix}
    </span>
  );
}

function MetricCard({
  title,
  value,
  decimals = 0,
  suffix = "",
  note,
}: MetricCardProps) {
  return (
    <motion.article
      className={styles.metricCard}
      whileHover={{ y: -6, scale: 1.015 }}
      transition={{ type: "spring", stiffness: 260, damping: 18 }}
    >
      <p className={styles.metricTitle}>{title}</p>
      <p className={styles.metricValue}>
        <AnimatedCounter value={value} decimals={decimals} suffix={suffix} />
      </p>
      <p className={styles.metricNote}>{note}</p>
    </motion.article>
  );
}

export default function AnalyticsDashboard() {
  const shellRef = useRef<HTMLElement | null>(null);

  const [rows, setRows] = useState<StudentRow[]>([]);
  const [selectedTargets, setSelectedTargets] = useState<string[]>([]);
  const [minAge, setMinAge] = useState(16);
  const [courseLimit, setCourseLimit] = useState(8);
  const [activePreset, setActivePreset] = useState<PresetMode>("balanced");
  const [autoTour, setAutoTour] = useState(false);
  const [activePieIndex, setActivePieIndex] = useState<number | undefined>(
    undefined,
  );
  const [focusedCourse, setFocusedCourse] = useState<CourseStat | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const particles = useMemo(
    () =>
      Array.from({ length: 14 }, (_, index) => ({
        id: index,
        left: `${(index * 7.7 + (index % 4) * 6) % 100}%`,
        size: 7 + (index % 5) * 3,
        delay: (index % 7) * 0.55,
        duration: 7 + (index % 6) * 1.35,
      })),
    [],
  );

  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) {
      return;
    }

    const handleMove = (event: MouseEvent) => {
      const rect = shell.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;

      shell.style.setProperty("--cursor-x", `${x}px`);
      shell.style.setProperty("--cursor-y", `${y}px`);
    };

    const handleLeave = () => {
      shell.style.setProperty("--cursor-x", "50%");
      shell.style.setProperty("--cursor-y", "18%");
    };

    shell.addEventListener("mousemove", handleMove);
    shell.addEventListener("mouseleave", handleLeave);

    return () => {
      shell.removeEventListener("mousemove", handleMove);
      shell.removeEventListener("mouseleave", handleLeave);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadCsv() {
      try {
        const response = await fetch("/data.csv");
        if (!response.ok) {
          throw new Error("Gagal membaca data.csv");
        }

        const csvText = await response.text();
        const parsed = Papa.parse<Record<string, string>>(csvText, {
          header: true,
          delimiter: ";",
          skipEmptyLines: true,
          transformHeader: cleanHeader,
        });

        if (parsed.errors.length) {
          throw new Error(
            parsed.errors[0]?.message || "Format CSV tidak valid",
          );
        }

        const normalizedRows: StudentRow[] = parsed.data
          .filter((row) =>
            Object.values(row).some(
              (value) => String(value ?? "").trim() !== "",
            ),
          )
          .map((row) => {
            const normalized: StudentRow = {};

            Object.entries(row).forEach(([key, rawValue]) => {
              const sanitizedKey = cleanHeader(key);
              const trimmed = rawValue?.trim() ?? "";
              const numeric = Number(trimmed.replace(",", "."));

              normalized[sanitizedKey] =
                trimmed !== "" && Number.isFinite(numeric) ? numeric : trimmed;
            });

            return normalized;
          });

        if (!cancelled) {
          setRows(normalizedRows);
          setLoading(false);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Terjadi kesalahan saat memuat data.",
          );
          setLoading(false);
        }
      }
    }

    loadCsv();

    return () => {
      cancelled = true;
    };
  }, []);

  const availableTargets = useMemo(() => {
    const values = new Set(
      rows.map((row) => toLabel(row[TARGET_COL])).filter(Boolean),
    );
    return Array.from(values).sort();
  }, [rows]);

  const ageRange = useMemo(() => {
    const ages = rows
      .map((row) => toNumber(row[AGE_COL]))
      .filter((value): value is number => value !== null);

    if (!ages.length) {
      return { min: 16, max: 70 };
    }

    return {
      min: Math.floor(Math.min(...ages)),
      max: Math.ceil(Math.max(...ages)),
    };
  }, [rows]);

  const presetConfigs = useMemo<Record<PresetKey, PresetConfig>>(() => {
    const graduateTargets = availableTargets.includes("Graduate")
      ? ["Graduate"]
      : availableTargets;
    const riskTargets = availableTargets.filter(
      (target) => target === "Dropout" || target === "Enrolled",
    );

    return {
      balanced: {
        label: "Balanced",
        blurb: "Mode netral dengan semua kelas target aktif.",
        targets: availableTargets,
        minAge: ageRange.min,
        courseLimit: 8,
      },
      "risk-watch": {
        label: "Risk Watch",
        blurb: "Fokus area rentan Dropout dan Enrolled.",
        targets: riskTargets.length ? riskTargets : availableTargets,
        minAge: Math.max(ageRange.min, 20),
        courseLimit: 12,
      },
      "success-lens": {
        label: "Success Lens",
        blurb: "Highlight perilaku profil mahasiswa Graduate.",
        targets: graduateTargets,
        minAge: ageRange.min,
        courseLimit: 10,
      },
      "mature-cohort": {
        label: "Mature Cohort",
        blurb: "Perbesar sinyal dari cohort usia yang lebih senior.",
        targets: availableTargets,
        minAge: Math.max(ageRange.min, 30),
        courseLimit: 8,
      },
    };
  }, [availableTargets, ageRange.min]);

  const applyPreset = useCallback(
    (preset: PresetKey) => {
      const config = presetConfigs[preset];
      if (!config) {
        return;
      }

      const safeTargets = config.targets.length
        ? config.targets
        : availableTargets;

      setSelectedTargets(safeTargets);
      setMinAge(clampNumber(config.minAge, ageRange.min, ageRange.max));
      setCourseLimit(config.courseLimit);
      setActivePreset(preset);
    },
    [availableTargets, ageRange.max, ageRange.min, presetConfigs],
  );

  useEffect(() => {
    if (!availableTargets.length || selectedTargets.length) {
      return;
    }

    applyPreset("balanced");
  }, [applyPreset, availableTargets.length, selectedTargets.length]);

  useEffect(() => {
    if (!autoTour || !availableTargets.length) {
      return;
    }

    let stepIndex = PRESET_ORDER.indexOf(
      activePreset === "custom" ? "balanced" : activePreset,
    );

    if (stepIndex < 0) {
      stepIndex = 0;
    }

    const timerId = window.setInterval(() => {
      stepIndex = (stepIndex + 1) % PRESET_ORDER.length;
      applyPreset(PRESET_ORDER[stepIndex]);
    }, 4600);

    return () => window.clearInterval(timerId);
  }, [activePreset, applyPreset, autoTour, availableTargets.length]);

  const filteredRows = useMemo(() => {
    if (!selectedTargets.length) {
      return [];
    }

    return rows.filter((row) => {
      const target = toLabel(row[TARGET_COL]);
      const age = toNumber(row[AGE_COL]);

      return (
        selectedTargets.includes(target) && (age === null || age >= minAge)
      );
    });
  }, [rows, selectedTargets, minAge]);

  const metrics = useMemo(() => {
    const totalStudents = filteredRows.length;
    const graduateCount = filteredRows.filter(
      (row) => toLabel(row[TARGET_COL]) === "Graduate",
    ).length;
    const dropoutCount = filteredRows.filter(
      (row) => toLabel(row[TARGET_COL]) === "Dropout",
    ).length;

    const admissionGrades = filteredRows
      .map((row) => toNumber(row[ADMISSION_COL]))
      .filter((value): value is number => value !== null);

    const tuitionCurrent = filteredRows.filter(
      (row) => toNumber(row[TUITION_COL]) === 1,
    ).length;

    return {
      totalStudents,
      graduateRate: totalStudents ? (graduateCount / totalStudents) * 100 : 0,
      dropoutRate: totalStudents ? (dropoutCount / totalStudents) * 100 : 0,
      avgAdmission: average(admissionGrades),
      tuitionRate: totalStudents ? (tuitionCurrent / totalStudents) * 100 : 0,
    };
  }, [filteredRows]);

  const momentumScore = useMemo(() => {
    const score =
      metrics.graduateRate * 0.45 +
      (100 - metrics.dropoutRate) * 0.35 +
      metrics.tuitionRate * 0.2;

    return clampNumber(score, 0, 100);
  }, [metrics.dropoutRate, metrics.graduateRate, metrics.tuitionRate]);

  const targetDistribution = useMemo<TargetCount[]>(() => {
    const counts = new Map<string, number>();

    filteredRows.forEach((row) => {
      const target = toLabel(row[TARGET_COL]) || "Unknown";
      counts.set(target, (counts.get(target) ?? 0) + 1);
    });

    return Array.from(counts.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [filteredRows]);

  const ageBandData = useMemo<AgeBand[]>(() => {
    const bins = [
      { label: "<= 19", min: -Infinity, max: 19 },
      { label: "20-24", min: 20, max: 24 },
      { label: "25-29", min: 25, max: 29 },
      { label: "30-39", min: 30, max: 39 },
      { label: ">= 40", min: 40, max: Infinity },
    ];

    return bins.map((bin) => {
      const students = filteredRows.filter((row) => {
        const age = toNumber(row[AGE_COL]);
        if (age === null) {
          return false;
        }

        return age >= bin.min && age <= bin.max;
      }).length;

      return { band: bin.label, students };
    });
  }, [filteredRows]);

  const courseStats = useMemo<CourseStat[]>(() => {
    const stats = new Map<string, { total: number; dropout: number }>();

    filteredRows.forEach((row) => {
      const course = toLabel(row[COURSE_COL]) || "Unknown";
      const target = toLabel(row[TARGET_COL]);
      const current = stats.get(course) ?? { total: 0, dropout: 0 };

      current.total += 1;
      if (target === "Dropout") {
        current.dropout += 1;
      }

      stats.set(course, current);
    });

    return Array.from(stats.entries())
      .map(([course, stat]) => ({
        course,
        total: stat.total,
        dropoutCount: stat.dropout,
        dropoutRate: stat.total ? (stat.dropout / stat.total) * 100 : 0,
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, courseLimit);
  }, [courseLimit, filteredRows]);

  const semesterPerformance = useMemo<SemesterPerformance[]>(() => {
    const grouped = new Map<string, { sem1: number[]; sem2: number[] }>();

    filteredRows.forEach((row) => {
      const target = toLabel(row[TARGET_COL]) || "Unknown";
      const sem1 = toNumber(row[SEM1_GRADE_COL]);
      const sem2 = toNumber(row[SEM2_GRADE_COL]);

      const current = grouped.get(target) ?? { sem1: [], sem2: [] };

      if (sem1 !== null) {
        current.sem1.push(sem1);
      }

      if (sem2 !== null) {
        current.sem2.push(sem2);
      }

      grouped.set(target, current);
    });

    return Array.from(grouped.entries()).map(([target, scores]) => ({
      target,
      sem1: average(scores.sem1),
      sem2: average(scores.sem2),
    }));
  }, [filteredRows]);

  const toggleTarget = (target: string) => {
    setActivePreset("custom");
    setSelectedTargets((previous) =>
      previous.includes(target)
        ? previous.filter((item) => item !== target)
        : [...previous, target],
    );
  };

  const handleMinAgeChange = (value: number) => {
    setActivePreset("custom");
    setMinAge(value);
  };

  const handleCourseLimitChange = (value: number) => {
    setActivePreset("custom");
    setCourseLimit(value);
  };

  const resetTargetFilter = () => {
    applyPreset("balanced");
  };

  const activePresetBlurb =
    activePreset === "custom"
      ? "Mode custom aktif. Kombinasi filter sepenuhnya dari interaksi kamu."
      : presetConfigs[activePreset].blurb;

  const noDataAfterFilter = filteredRows.length === 0;

  if (loading) {
    return (
      <main className={styles.shell}>
        <section className={styles.hero}>
          <h1>Memuat Dashboard...</h1>
          <p>Data sedang dibaca dari CSV untuk menyiapkan visual interaktif.</p>
        </section>
      </main>
    );
  }

  if (error) {
    return (
      <main className={styles.shell}>
        <section className={styles.hero}>
          <h1>Dashboard gagal dimuat</h1>
          <p>{error}</p>
        </section>
      </main>
    );
  }

  return (
    <main ref={shellRef} className={styles.shell}>
      <div className={styles.backgroundStage} aria-hidden="true">
        <div className={styles.blobOne} />
        <div className={styles.blobTwo} />
        <div className={styles.gridTexture} />
        <div className={styles.particleField}>
          {particles.map((particle) => (
            <motion.span
              key={particle.id}
              className={styles.particle}
              style={{
                left: particle.left,
                width: particle.size,
                height: particle.size,
              }}
              initial={{ opacity: 0, y: 22 }}
              animate={{
                opacity: [0, 0.8, 0],
                y: [22, -130],
                x: [0, particle.id % 2 === 0 ? 18 : -18, 0],
              }}
              transition={{
                duration: particle.duration,
                delay: particle.delay,
                ease: "easeInOut",
                repeat: Number.POSITIVE_INFINITY,
              }}
            />
          ))}
        </div>
      </div>

      <motion.section
        className={styles.hero}
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.65 }}
      >
        <div className={styles.heroTopRow}>
          <p className={styles.kicker}>Interactive Education Analytics</p>
          <button
            type="button"
            className={`${styles.tourButton} ${autoTour ? styles.tourButtonActive : ""}`}
            onClick={() => setAutoTour((previous) => !previous)}
          >
            {autoTour ? "Stop Data Tour" : "Start Data Tour"}
          </button>
        </div>

        <h1>Dashboard Prediksi Status Mahasiswa</h1>
        <p>
          Sekarang lebih imersif: spotlight mengikuti cursor, preset skenario
          sekali klik, auto-tour, partikel bergerak, dan interaksi chart klik
          langsung ke filter.
        </p>

        <div className={styles.heroSignals}>
          <div
            className={styles.signalRing}
            style={{
              background: `conic-gradient(#0f766e ${momentumScore * 3.6}deg, rgba(15, 118, 110, 0.16) 0deg)`,
            }}
          >
            <div className={styles.signalRingInner}>
              <strong>{momentumScore.toFixed(1)}</strong>
              <small>Momentum</small>
            </div>
          </div>

          <div className={styles.signalMeta}>
            <p>
              Preset aktif:{" "}
              <b>
                {activePreset === "custom"
                  ? "Custom"
                  : presetConfigs[activePreset].label}
              </b>
            </p>
            <p>
              Data aktif: <b>{filteredRows.length.toLocaleString("id-ID")}</b>{" "}
              mahasiswa
            </p>
            <p className={styles.signalSubtext}>{activePresetBlurb}</p>
          </div>
        </div>
      </motion.section>

      <motion.section
        className={styles.filterPanel}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15, duration: 0.55 }}
      >
        <div className={styles.filterHeader}>
          <h2>Kontrol Interaktif</h2>
          <button
            type="button"
            onClick={resetTargetFilter}
            className={styles.resetButton}
          >
            Reset Balanced View
          </button>
        </div>

        <div className={styles.presetRow}>
          {PRESET_ORDER.map((preset) => {
            const isActive = activePreset === preset;

            return (
              <button
                key={preset}
                type="button"
                className={`${styles.presetButton} ${isActive ? styles.presetButtonActive : ""}`}
                onClick={() => applyPreset(preset)}
              >
                {presetConfigs[preset].label}
              </button>
            );
          })}
        </div>

        <p className={styles.presetBlurb}>{activePresetBlurb}</p>

        <div className={styles.chips}>
          {availableTargets.map((target) => {
            const active = selectedTargets.includes(target);

            return (
              <button
                type="button"
                key={target}
                className={`${styles.chip} ${active ? styles.chipActive : ""}`}
                onClick={() => toggleTarget(target)}
              >
                {target}
              </button>
            );
          })}
        </div>

        <div className={styles.sliderRow}>
          <label htmlFor="min-age">
            Umur minimum mahasiswa: {minAge} tahun
          </label>
          <input
            id="min-age"
            type="range"
            min={ageRange.min}
            max={ageRange.max}
            value={minAge}
            onChange={(event) => handleMinAgeChange(Number(event.target.value))}
          />
        </div>

        <div className={styles.sliderRow}>
          <label htmlFor="course-limit">
            Jumlah course teratas: {courseLimit}
          </label>
          <input
            id="course-limit"
            type="range"
            min={5}
            max={15}
            value={courseLimit}
            onChange={(event) =>
              handleCourseLimitChange(Number(event.target.value))
            }
          />
        </div>
      </motion.section>

      {noDataAfterFilter ? (
        <section className={styles.emptyState}>
          <h3>Tidak ada data untuk kombinasi filter ini</h3>
          <p>
            Coba aktifkan kembali target lain atau turunkan batas umur minimum.
          </p>
        </section>
      ) : (
        <>
          <motion.section
            className={styles.metricsGrid}
            initial="hidden"
            animate="show"
            variants={{
              hidden: { opacity: 0 },
              show: {
                opacity: 1,
                transition: { staggerChildren: 0.08, delayChildren: 0.2 },
              },
            }}
          >
            <motion.div
              variants={{
                hidden: { opacity: 0, y: 20 },
                show: { opacity: 1, y: 0 },
              }}
            >
              <MetricCard
                title="Jumlah Mahasiswa"
                value={metrics.totalStudents}
                note="Total setelah filter aktif"
              />
            </motion.div>

            <motion.div
              variants={{
                hidden: { opacity: 0, y: 20 },
                show: { opacity: 1, y: 0 },
              }}
            >
              <MetricCard
                title="Tingkat Graduate"
                value={metrics.graduateRate}
                decimals={1}
                suffix="%"
                note="Proporsi target Graduate"
              />
            </motion.div>

            <motion.div
              variants={{
                hidden: { opacity: 0, y: 20 },
                show: { opacity: 1, y: 0 },
              }}
            >
              <MetricCard
                title="Tingkat Dropout"
                value={metrics.dropoutRate}
                decimals={1}
                suffix="%"
                note="Dropout pada data terfilter"
              />
            </motion.div>

            <motion.div
              variants={{
                hidden: { opacity: 0, y: 20 },
                show: { opacity: 1, y: 0 },
              }}
            >
              <MetricCard
                title="Rata-rata Admission"
                value={metrics.avgAdmission}
                decimals={2}
                note="Skor admission grade"
              />
            </motion.div>

            <motion.div
              variants={{
                hidden: { opacity: 0, y: 20 },
                show: { opacity: 1, y: 0 },
              }}
            >
              <MetricCard
                title="Tuition Up-to-date"
                value={metrics.tuitionRate}
                decimals={1}
                suffix="%"
                note="Kepatuhan pembayaran tuition"
              />
            </motion.div>

            <motion.div
              variants={{
                hidden: { opacity: 0, y: 20 },
                show: { opacity: 1, y: 0 },
              }}
            >
              <MetricCard
                title="Momentum Score"
                value={momentumScore}
                decimals={1}
                suffix="/100"
                note="Sinyal gabungan performa"
              />
            </motion.div>
          </motion.section>

          <section className={styles.chartsGrid}>
            <motion.article
              className={styles.chartCard}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.3 }}
              transition={{ duration: 0.55 }}
            >
              <div className={styles.cardHeading}>
                <h3>Distribusi Target</h3>
                <p>Klik pie slice untuk toggle filter target secara langsung</p>
              </div>
              <div className={styles.chartWrap}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={targetDistribution}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={50}
                      outerRadius={96}
                      onMouseEnter={(_, index) => setActivePieIndex(index)}
                      onMouseLeave={() => setActivePieIndex(undefined)}
                      onClick={(sliceData) => {
                        const clickedTarget = toLabel(
                          (sliceData as TargetCount).name,
                        );

                        if (clickedTarget) {
                          toggleTarget(clickedTarget);
                        }
                      }}
                    >
                      {targetDistribution.map((entry, index) => (
                        <Cell
                          key={`${entry.name}-slice`}
                          fill={palette[index % palette.length]}
                          fillOpacity={
                            activePieIndex === undefined ||
                            activePieIndex === index
                              ? 1
                              : 0.42
                          }
                          stroke={
                            activePieIndex === index ? "#12315f" : "transparent"
                          }
                          strokeWidth={activePieIndex === index ? 2 : 0}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value) => {
                        const numeric = Number(value);
                        return Number.isFinite(numeric)
                          ? `${numeric.toLocaleString("id-ID")} mahasiswa`
                          : "-";
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </motion.article>

            <motion.article
              className={styles.chartCard}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.3 }}
              transition={{ duration: 0.6 }}
            >
              <div className={styles.cardHeading}>
                <h3>Distribusi Umur</h3>
                <p>Area chart dengan efek glow untuk sebaran cohort usia</p>
              </div>
              <div className={styles.chartWrap}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={ageBandData}>
                    <defs>
                      <linearGradient
                        id="ageGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor="#ff6b4a"
                          stopOpacity={0.78}
                        />
                        <stop
                          offset="100%"
                          stopColor="#ff6b4a"
                          stopOpacity={0.08}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(15, 118, 110, 0.22)"
                    />
                    <XAxis dataKey="band" />
                    <YAxis allowDecimals={false} />
                    <Tooltip
                      formatter={(value) => {
                        const numeric = Number(value);
                        return Number.isFinite(numeric)
                          ? `${numeric.toLocaleString("id-ID")} mahasiswa`
                          : "-";
                      }}
                    />
                    <Area
                      dataKey="students"
                      stroke="#ff6b4a"
                      fill="url(#ageGradient)"
                      strokeWidth={3}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </motion.article>

            <motion.article
              className={styles.chartCard}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.3 }}
              transition={{ duration: 0.62 }}
            >
              <div className={styles.cardHeading}>
                <h3>Rata-rata Nilai per Target</h3>
                <p>Perbandingan grade semester 1 dan 2</p>
              </div>
              <div className={styles.chartWrap}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={semesterPerformance}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(20, 83, 45, 0.16)"
                    />
                    <XAxis dataKey="target" />
                    <YAxis />
                    <Tooltip
                      formatter={(value) => {
                        const numeric = Number(value);
                        return Number.isFinite(numeric)
                          ? numeric.toFixed(2)
                          : "-";
                      }}
                    />
                    <Bar
                      dataKey="sem1"
                      fill="#0f766e"
                      radius={[8, 8, 0, 0]}
                      name="Semester 1"
                    />
                    <Bar
                      dataKey="sem2"
                      fill="#f4b63d"
                      radius={[8, 8, 0, 0]}
                      name="Semester 2"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </motion.article>

            <motion.article
              className={styles.chartCard}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.3 }}
              transition={{ duration: 0.68 }}
            >
              <div className={styles.cardHeading}>
                <h3>Top Course + Risiko Dropout</h3>
                <p>Hover chart untuk melihat detail cohort per course</p>
              </div>
              <div className={styles.chartWrap}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={courseStats}
                    layout="vertical"
                    margin={{ left: 14, right: 14, top: 12, bottom: 12 }}
                    onMouseMove={(state) => {
                      const payload = (
                        state as {
                          activePayload?: Array<{ payload?: CourseStat }>;
                        }
                      )?.activePayload?.[0]?.payload;

                      setFocusedCourse(payload ?? null);
                    }}
                    onMouseLeave={() => setFocusedCourse(null)}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(31, 58, 138, 0.14)"
                    />
                    <XAxis type="number" />
                    <YAxis type="category" dataKey="course" width={58} />
                    <Tooltip
                      formatter={(value, name) => {
                        const numeric = Number(value);
                        if (!Number.isFinite(numeric)) {
                          return "-";
                        }

                        if (name === "dropoutRate") {
                          return `${numeric.toFixed(1)}%`;
                        }

                        return `${numeric.toLocaleString("id-ID")} mahasiswa`;
                      }}
                    />
                    <Bar
                      dataKey="total"
                      fill="#1f3a8a"
                      radius={[0, 9, 9, 0]}
                      name="total"
                    />
                    <Bar
                      dataKey="dropoutRate"
                      fill="#ff6b4a"
                      radius={[0, 9, 9, 0]}
                      name="dropoutRate"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <AnimatePresence mode="wait">
                {focusedCourse && (
                  <motion.div
                    key={focusedCourse.course}
                    className={styles.courseFocus}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    transition={{ duration: 0.28 }}
                  >
                    <p>
                      Focus Course: <b>{focusedCourse.course}</b>
                    </p>
                    <span>
                      {focusedCourse.total.toLocaleString("id-ID")} mahasiswa
                    </span>
                    <span>{focusedCourse.dropoutCount} dropout</span>
                    <span>{focusedCourse.dropoutRate.toFixed(1)}% risk</span>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.article>
          </section>
        </>
      )}
    </main>
  );
}
