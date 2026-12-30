import React, { useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { TopStatusBar } from './components/TopStatusBar';
import { StudioProvider, useStudio } from './utils/studioContext';
import { DashboardView } from './views/DashboardView';
import { CamerasView } from './views/CamerasView';
import { ScoreboardView } from './views/ScoreboardView';
import { AdvertisementsView } from './views/AdvertisementsView';
import { VideoAdsView } from './views/VideoAdsView';
import { TickerView } from './views/TickerView';
import { SceneManagerView } from './views/SceneManagerView';
import { StreamingSettingsView } from './views/StreamingSettingsView';
import { PhoneCameraView } from './views/PhoneCameraView';
import { parseCameraRoute } from '../shared/studioLogic';

const StudioShell: React.FC = () => {
  const { activeNav, toast, loading } = useStudio();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const renderView = () => {
    switch (activeNav) {
      case 'cameras':
        return <CamerasView />;
      case 'scoreboard':
        return <ScoreboardView />;
      case 'advertisements':
        return <AdvertisementsView />;
      case 'video-ads':
        return <VideoAdsView />;
      case 'ticker':
        return <TickerView />;
      case 'scenes':
        return <SceneManagerView />;
      case 'settings':
        return <StreamingSettingsView />;
      case 'dashboard':
      default:
        return <DashboardView />;
    }
  };

  return (
    <div className="min-h-screen flex bg-[#0B0E11] text-slate-100">
      <Sidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <TopStatusBar onOpenMobileMenu={() => setMobileMenuOpen(true)} />
        <main className="flex-1 min-w-0 overflow-x-hidden">
          {loading ? (
            <div className="p-8 text-sm text-slate-400">
              Loading Football Live Studio...
            </div>
          ) : (
            renderView()
          )}
        </main>
      </div>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg border text-xs font-medium shadow-lg transition-all ${
            toast.type === 'error'
              ? 'bg-red-950/95 border-red-500/50 text-red-100'
              : toast.type === 'success'
                ? 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100'
                : 'bg-[#181E27]/95 border-[#2A3342] text-slate-100'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
};

export default function App() {
  if (typeof window !== 'undefined') {
    const pathname = window.location.pathname;
    const cameraSlot = parseCameraRoute(pathname);
    if (cameraSlot) {
      return <PhoneCameraView slotId={cameraSlot} />;
    }
    if (pathname.replace(/\/+$/, '').toLowerCase() === '/camera') {
      return (
        <div className="min-h-screen bg-[#0B0E11] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#12161C] border border-[#222A36] rounded-xl p-6 text-center space-y-3">
            <h1 className="font-[var(--font-display)] text-2xl font-bold text-amber-400">
              নির্দিষ্ট ক্যামেরা লিঙ্ক ব্যবহার করুন
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              প্রতিটি ক্যামেরার জন্য এখন আলাদা URL ব্যবহার করা হয়:{' '}
              <span className="font-mono text-slate-100">/cam1</span> থেকে{' '}
              <span className="font-mono text-slate-100">/cam6</span>। Dashboard-এর Cameras
              পাতা থেকে সংশ্লিষ্ট ক্যামেরার QR Code স্ক্যান করুন।
            </p>
            <a
              href="/"
              className="inline-block mt-2 px-4 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0B0E11] text-xs font-semibold"
            >
              Dashboard-এ ফিরে যান
            </a>
          </div>
        </div>
      );
    }
  }

  return (
    <StudioProvider>
      <StudioShell />
    </StudioProvider>
  );
}
