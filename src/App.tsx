import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { firebaseConfigured } from './lib/firebase';
import { Spinner, FullCenter, Panel } from './components/ui';
import { HomePage } from './pages/HomePage';
import { JoinPage } from './pages/JoinPage';
import { StudentRoomPage } from './pages/StudentRoomPage';

const TeacherHomePage = lazy(() => import('./pages/TeacherHomePage'));
const TeacherRoomPage = lazy(() => import('./pages/TeacherRoomPage'));
const WordsPage = lazy(() => import('./pages/WordsPage'));

export function App() {
  if (!firebaseConfigured) {
    return (
      <FullCenter>
        <Panel className="max-w-lg p-8">
          <h1 className="mb-2 text-xl font-bold">Firebase 설정이 필요해요</h1>
          <p className="text-ink-soft">
            <code>.env.local</code> 파일에 <code>VITE_FIREBASE_*</code> 값을 넣은 뒤 다시 실행해 주세요. 자세한 방법은 README.md 의
            'Firebase 초기 설정'을 참고하세요.
          </p>
        </Panel>
      </FullCenter>
    );
  }
  return (
    <Suspense fallback={<FullCenter><Spinner /></FullCenter>}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/join" element={<JoinPage />} />
        <Route path="/j/:code" element={<JoinPage />} />
        <Route path="/room/:roomId" element={<StudentRoomPage />} />
        <Route path="/teacher" element={<TeacherHomePage />} />
        <Route path="/teacher/words" element={<WordsPage />} />
        <Route path="/teacher/room/:roomId" element={<TeacherRoomPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
