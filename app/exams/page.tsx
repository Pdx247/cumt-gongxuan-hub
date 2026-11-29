"use client";

import ExamLookup from "../../components/exam-lookup";
import { useApp } from "../../components/app-shell";

export default function ExamsPage() {
  const {
    courses,
    examResult,
    setExamResult,
    goBack,
    openBank,
    startPractice,
    openUpload,
    searchLibrary,
  } = useApp();

  return (
    <ExamLookup
      courses={courses}
      result={examResult}
      onResult={setExamResult}
      onBack={() => goBack("/")}
      onDetail={openBank}
      onStart={(course) => startPractice(course, "顺序练习")}
      onUploadCourse={(courseName) => openUpload(courseName)}
      onSearchLibrary={searchLibrary}
    />
  );
}
