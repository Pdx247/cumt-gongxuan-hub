"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, BookOpen, Calendar, CalendarSearch, Clock,
  Folder, GraduationCap, MapPin, Search, Upload, X,
} from "lucide-react";
import { matchCourseBanks, type MatchableBank } from "../lib/course-match";

export type ExamScheduleItem = {
  course: string;
  teachingClass: string;
  date: string;
  weekday: string;
  time: string;
  room: string;
};

export type ExamLookupResult = {
  term: string;
  student: {
    studentId: string;
    name: string;
    college: string;
    major: string;
    className: string;
  };
  exams: ExamScheduleItem[];
};

const STORAGE_KEY = "zhixuan-exam-student-id";

function formatExamDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  return `${Number(match[2])}月${Number(match[3])}日`;
}

export default function ExamLookup<T extends MatchableBank & { questionCount: number }>({
  courses,
  result,
  onResult,
  onBack,
  onDetail,
  onStart,
  onUploadCourse,
  onSearchLibrary,
}: {
  courses: readonly T[];
  result: ExamLookupResult | null;
  onResult: (next: ExamLookupResult | null) => void;
  onBack: () => void;
  onDetail: (course: T) => void;
  onStart: (course: T) => void;
  onUploadCourse: (courseName: string) => void;
  onSearchLibrary: (courseName: string) => void;
}) {
  const [studentId, setStudentId] = useState(result?.student.studentId || "");
  const [savedId, setSavedId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let stored = "";
    try { stored = localStorage.getItem(STORAGE_KEY) || ""; } catch { stored = ""; }
    if (stored) queueMicrotask(() => setSavedId(stored));
    return () => { abortRef.current?.abort(); };
  }, []);

  const search = useCallback(async (rawInput: string) => {
    const cleaned = rawInput.normalize("NFKC").trim();
    if (!cleaned) {
      setError("请输入学号");
      return;
    }
    if (!/^[0-9A-Za-z]{4,20}$/.test(cleaned)) {
      setError("请输入正确的学号");
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/ai/exams?studentId=${encodeURIComponent(cleaned)}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null) as (ExamLookupResult & { error?: string }) | null;
      if (!response.ok) {
        onResult(null);
        setError(payload?.error || (response.status === 429 ? "查询过于频繁，请稍后再试" : "查询失败，请稍后重试"));
        return;
      }
      if (!payload || !payload.student || !Array.isArray(payload.exams)) {
        onResult(null);
        setError("返回数据异常，请稍后重试");
        return;
      }
      setStudentId(payload.student.studentId);
      setSavedId(payload.student.studentId);
      try { localStorage.setItem(STORAGE_KEY, payload.student.studentId); } catch { /* ignore storage errors */ }
      onResult(payload);
    } catch (reason) {
      if (controller.signal.aborted && abortRef.current !== controller) return;
      onResult(null);
      setError(controller.signal.aborted ? "查询超时，请重试" : reason instanceof Error ? reason.message : "网络异常，请重试");
    } finally {
      window.clearTimeout(timeout);
      if (abortRef.current === controller) setLoading(false);
    }
  }, [onResult]);

  const examMatches = useMemo(() => {
    if (!result) return [];
    return result.exams.map((exam) => ({
      exam,
      matches: matchCourseBanks(exam.course, courses),
    }));
  }, [result, courses]);

  const matchedCount = examMatches.filter((item) => item.matches.length > 0).length;
  const unmatchedCount = examMatches.length - matchedCount;

  return (
    <section className="sub-page library-width exam-lookup-page">
      <button className="back-link" onClick={onBack}>
        <ArrowLeft />返回题库
      </button>

      <div className="sub-title exam-lookup-heading">
        <div>
          <span><CalendarSearch /></span>
          <div>
            <h1>考场查询</h1>
            <p>{result?.term || "2026-2027-1学期尔雅网络通识课程"}</p>
          </div>
        </div>
      </div>

      <form
        className="exam-search-form"
        onSubmit={(event) => {
          event.preventDefault();
          void search(studentId);
        }}
      >
        <div className="exam-search-box">
          <Search aria-hidden="true" />
          <input
            type="text"
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            maxLength={20}
            aria-label="输入学号查询考场"
            placeholder="输入学号"
            value={studentId}
            onChange={(event) => {
              setStudentId(event.target.value);
              if (error) setError("");
            }}
          />
          {studentId && !loading && (
            <button
              type="button"
              className="exam-search-clear"
              aria-label="清空学号"
              onClick={() => {
                setStudentId("");
                setError("");
                onResult(null);
              }}
            >
              <X />
            </button>
          )}
          <button type="submit" className="exam-search-submit" disabled={loading}>
            {loading ? "查询中…" : "查询"}
          </button>
        </div>
        {savedId && savedId !== result?.student.studentId && (
          <div className="exam-recent-row">
            <span>最近</span>
            <button
              type="button"
              onClick={() => {
                setStudentId(savedId);
                void search(savedId);
              }}
            >
              {savedId}
            </button>
          </div>
        )}
      </form>

      {error && (
        <div className="exam-feedback-error" role="alert">
          {error}
        </div>
      )}

      {result && (
        <div className="exam-result-stack">
          <article className="exam-student-card">
            <div className="exam-student-profile">
              <div className="exam-student-title">
                <GraduationCap aria-hidden="true" />
                <strong>{result.student.name}</strong>
                <span className="exam-student-id">{result.student.studentId}</span>
              </div>
              <p className="exam-student-meta">
                {[result.student.college, result.student.major, result.student.className].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="exam-summary-pills" aria-label="考试与题库统计">
              <span><strong>{examMatches.length}</strong> 门考试</span>
              <span className="matched"><strong>{matchedCount}</strong> 门有题库</span>
              {unmatchedCount > 0 && <span className="unmatched"><strong>{unmatchedCount}</strong> 门待上传</span>}
            </div>
          </article>

          <div className="exam-card-list">
            {examMatches.map(({ exam, matches }, index) => {
              const primary = matches[0] || null;
              const extras = matches.slice(1);
              return (
                <article
                  className={`exam-card ${primary ? "has-bank" : "no-bank"}`}
                  key={`${exam.course}-${exam.date}-${exam.time}-${index}`}
                >
                  <div className="exam-card-schedule">
                    <div className="exam-schedule-date">
                      <Calendar aria-hidden="true" />
                      <strong>{formatExamDate(exam.date)}</strong>
                      {exam.weekday && <em>{exam.weekday}</em>}
                    </div>
                    <div className="exam-schedule-time">
                      <Clock aria-hidden="true" />
                      <span>{exam.time || "时间待定"}</span>
                    </div>
                    <div className="exam-schedule-room">
                      <MapPin aria-hidden="true" />
                      <strong>{exam.room || "机房待定"}</strong>
                    </div>
                  </div>

                  <div className="exam-card-main">
                    <h3>{exam.course}</h3>
                    {primary ? (
                      <div className="exam-bank-meta">
                        <button type="button" className="exam-bank-link" onClick={() => onDetail(primary.bank)}>
                          <Folder aria-hidden="true" />
                          <span>{primary.bank.course}</span>
                          <em>{primary.bank.questionCount} 题</em>
                        </button>
                        {!primary.exact && <span className="exam-tag fuzzy">模糊匹配</span>}
                        {extras.map((extra) => (
                          <button
                            key={extra.bank.slug}
                            type="button"
                            className="exam-extra-chip"
                            onClick={() => onDetail(extra.bank)}
                          >
                            {extra.bank.course} · {extra.bank.questionCount} 题
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="exam-bank-meta">
                        <span className="exam-tag missing">暂无题库</span>
                      </div>
                    )}
                  </div>

                  <div className="exam-card-actions">
                    {primary ? (
                      <>
                        <button className="exam-btn-primary" onClick={() => onStart(primary.bank)}>
                          <BookOpen aria-hidden="true" />开始刷题
                        </button>
                        <button className="exam-btn-outline" onClick={() => onDetail(primary.bank)}>
                          查看题库
                        </button>
                      </>
                    ) : (
                      <>
                        <button className="exam-btn-upload" onClick={() => onUploadCourse(exam.course)}>
                          <Upload aria-hidden="true" />去上传
                        </button>
                        <button
                          className="exam-btn-ghost"
                          aria-label={`在题库中搜索 ${exam.course}`}
                          onClick={() => onSearchLibrary(exam.course)}
                        >
                          <Search aria-hidden="true" />搜题库
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
