import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, StrictMode, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { Layout } from '@/components/Layout';
import { RequireAdmin } from '@/components/RequireAdmin';
import { RequireBoard } from '@/components/RequireBoard';
import { RequireMember } from '@/components/RequireMember';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { TopPage } from '@/pages/TopPage';
import { SessionProvider } from '@/session/SessionProvider';
import { applyCachedAccent } from '@/lib/theme';
import '@/styles.css';

// 前に開いたときのテーマカラーを、最初の表示の前に当てる（標準の色が一瞬見えないように）
applyCachedAccent();

// トップページとページが見つからない画面のほかは、開いたときに読み込む（最初の読み込みを軽くするため）
const page = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));
const AdminEventsPage = page(() => import('@/pages/admin/AdminEventsPage'), 'AdminEventsPage');
const AdminHelpPage = page(() => import('@/pages/admin/AdminHelpPage'), 'AdminHelpPage');
const HelpPage = page(() => import('@/pages/HelpPage'), 'HelpPage');
const PrivacyPage = page(() => import('@/pages/PrivacyPage'), 'PrivacyPage');
const DataPage = page(() => import('@/pages/admin/DataPage'), 'DataPage');
const ApplicationsPage = page(() => import('@/pages/admin/ApplicationsPage'), 'ApplicationsPage');
const AttendancePage = page(() => import('@/pages/admin/AttendancePage'), 'AttendancePage');
const InquiriesPage = page(() => import('@/pages/admin/InquiriesPage'), 'InquiriesPage');
const MailComposePage = page(() => import('@/pages/admin/MailComposePage'), 'MailComposePage');
const MailsPage = page(() => import('@/pages/admin/MailsPage'), 'MailsPage');
const MemberDetailPage = page(() => import('@/pages/admin/MemberDetailPage'), 'MemberDetailPage');
const MembersPage = page(() => import('@/pages/admin/MembersPage'), 'MembersPage');
const SettingsPage = page(() => import('@/pages/admin/SettingsPage'), 'SettingsPage');
const BoardPage = page(() => import('@/pages/BoardPage'), 'BoardPage');
const TopicNewPage = page(() => import('@/pages/TopicNewPage'), 'TopicNewPage');
const TopicPage = page(() => import('@/pages/TopicPage'), 'TopicPage');
const ContactPage = page(() => import('@/pages/ContactPage'), 'ContactPage');
const EventDetailPage = page(() => import('@/pages/EventDetailPage'), 'EventDetailPage');
const EventsPage = page(() => import('@/pages/EventsPage'), 'EventsPage');
const JoinPage = page(() => import('@/pages/JoinPage'), 'JoinPage');
const MembersDirectoryPage = page(() => import('@/pages/MembersDirectoryPage'), 'MembersDirectoryPage');
const MyPage = page(() => import('@/pages/MyPage'), 'MyPage');
const SetupPage = page(() => import('@/pages/SetupPage'), 'SetupPage');
const EventEditPage = page(() => import('@/pages/admin/EventEditPage'), 'EventEditPage');
const EventNewPage = page(() => import('@/pages/admin/EventEditPage'), 'EventNewPage');
const RosterPage = page(() => import('@/pages/admin/RosterPage'), 'RosterPage');
const FormerMembersPage = page(() => import('@/pages/admin/FormerMembersPage'), 'FormerMembersPage');

const queryClient = new QueryClient({
  // 権限のエラーは再試行しても変わらないので、再試行は 1 回だけにする
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

// GitHub Pages のサブパス（web/vite.config.ts の base）。/ で配信するときは空になる
const basename = import.meta.env.BASE_URL.replace(/\/+$/, '');

const router = createBrowserRouter(
  [
    {
      element: <Layout />,
      children: [
        { path: '/', element: <TopPage /> },
        { path: '/setup', element: <SetupPage /> },
        { path: '/join', element: <JoinPage /> },
        { path: '/help', element: <HelpPage /> },
        { path: '/privacy', element: <PrivacyPage /> },
        {
          element: <RequireMember />,
          children: [
            { path: '/events', element: <EventsPage /> },
            { path: '/events/:id', element: <EventDetailPage /> },
            {
              // 掲示板を使わない設定のときは、URL を直接開いても「ページが見つかりません」にする
              element: <RequireBoard />,
              children: [
                { path: '/board', element: <BoardPage /> },
                { path: '/board/new', element: <TopicNewPage /> },
                { path: '/board/:id', element: <TopicPage /> },
              ],
            },
            { path: '/members', element: <MembersDirectoryPage /> },
            { path: '/me', element: <MyPage /> },
            { path: '/contact', element: <ContactPage /> },
          ],
        },
        {
          element: <RequireAdmin />,
          children: [
            { path: '/admin/applications', element: <ApplicationsPage /> },
            { path: '/admin/events', element: <AdminEventsPage /> },
            { path: '/admin/events/new', element: <EventNewPage /> },
            { path: '/admin/events/:id', element: <EventEditPage /> },
            { path: '/admin/events/:id/roster', element: <RosterPage /> },
            { path: '/admin/attendance', element: <AttendancePage /> },
            { path: '/admin/members', element: <MembersPage /> },
            { path: '/admin/members/:uid', element: <MemberDetailPage /> },
            { path: '/admin/former-members', element: <FormerMembersPage /> },
            { path: '/admin/mails', element: <MailsPage /> },
            { path: '/admin/mails/new', element: <MailComposePage /> },
            { path: '/admin/inquiries', element: <InquiriesPage /> },
            { path: '/admin/settings', element: <SettingsPage /> },
            { path: '/admin/data', element: <DataPage /> },
            { path: '/admin/help', element: <AdminHelpPage /> },
          ],
        },
        { path: '*', element: <NotFoundPage /> },
      ],
    },
  ],
  { basename },
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <RouterProvider router={router} />
      </SessionProvider>
    </QueryClientProvider>
  </StrictMode>,
);
