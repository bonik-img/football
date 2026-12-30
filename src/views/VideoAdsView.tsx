import React, { useRef, useState } from 'react';
import { Film, Pause, Play, Square, Trash2, Upload } from 'lucide-react';
import { formatBytes, formatDuration } from '../../shared/studioLogic';
import { studioApi } from '../utils/api';
import { useStudio } from '../utils/studioContext';

export const VideoAdsView: React.FC = () => {
  const { state, playVideoAd, pauseVideoAd, stopVideoAd, showToast } = useStudio();
  const [adName, setAdName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const created = await studioApi.uploadVideoAd(file, adName.trim() || undefined);
      setAdName('');
      setPreviewUrl(created.url);
      showToast(`Uploaded video ad "${created.name}"`, 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleDelete = async (id: string, name: string) => {
    try {
      await studioApi.deleteVideoAd(id);
      showToast(`Deleted "${name}"`, 'info');
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const activeVideoId = state.videoPlayback.activeVideoId;
  const activeStatus = state.videoPlayback.status;

  return (
    <div className="p-4 lg:p-6 max-w-[1400px] mx-auto space-y-6">
      {/* Upload Card */}
      <section className="bg-[#12161C] border border-[#222A36] rounded-lg p-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-100">
            Video Advertisement Library (MP4 / H.264)
          </h2>
          <p className="text-xs text-slate-400">
            Playing a video ad automatically hides Camera, Scoreboard, Logo, L-Shape Ad, and Ticker — then restores your previous scene when finished or stopped. Live streaming stays online.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={adName}
            onChange={(e) => setAdName(e.target.value)}
            placeholder="Video ad title (optional)"
            className="bg-[#0B0E11] border border-[#2A3342] rounded-md px-3 py-2 text-xs text-slate-100 w-48"
          />
          <input
            ref={fileRef}
            type="file"
            accept="video/mp4,.mp4,.m4v"
            onChange={(e) => void handleUpload(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-2 px-4 py-2 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-[#0B0E11] text-xs font-semibold whitespace-nowrap"
          >
            <Upload className="h-4 w-4" />
            <span>{uploading ? 'Uploading...' : 'Upload MP4'}</span>
          </button>
        </div>
      </section>

      {/* Active Playback Status Banner */}
      {activeStatus !== 'stopped' && activeVideoId && (
        <section className="bg-amber-500/10 border border-amber-500/40 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-amber-300">
              Full-Screen Video Ad {activeStatus === 'paused' ? 'Paused' : 'Playing'} On Air
            </p>
            <p className="text-xs text-amber-200/80">
              All overlays and camera feeds are hidden until the video finishes or you press Stop.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void pauseVideoAd()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#181E27] hover:bg-[#242D3B] text-slate-100 text-xs font-semibold"
            >
              {activeStatus === 'paused' ? (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Resume</span>
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5 fill-current" />
                  <span>Pause</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void stopVideoAd()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Stop & Restore Scene</span>
            </button>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_360px] gap-6 items-start">
        {/* Library Grid */}
        <section>
          {state.videoAds.length === 0 ? (
            <div className="bg-[#12161C] border border-dashed border-[#2A3342] rounded-lg p-12 text-center space-y-2">
              <Film className="h-8 w-8 text-slate-500 mx-auto" />
              <p className="text-sm font-medium text-slate-200">No video advertisements uploaded</p>
              <p className="text-xs text-slate-400">
                Upload an MP4 (H.264) sponsor video. FFmpeg will automatically extract its duration and thumbnail.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {state.videoAds.map((video) => {
                const isActive = activeVideoId === video.id && activeStatus !== 'stopped';
                return (
                  <div
                    key={video.id}
                    className={`bg-[#12161C] border rounded-lg overflow-hidden ${
                      isActive ? 'border-amber-500/70' : 'border-[#222A36]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewUrl(video.url)}
                      className="block w-full aspect-video bg-[#07090C] relative overflow-hidden"
                    >
                      {video.thumbnailUrl ? (
                        <img
                          src={video.thumbnailUrl}
                          alt={video.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-500">
                          <Film className="h-8 w-8" />
                        </div>
                      )}
                      {video.durationSec > 0 && (
                        <span className="absolute bottom-2 right-2 bg-black/80 text-white text-[11px] font-mono px-1.5 py-0.5 rounded">
                          {formatDuration(video.durationSec)}
                        </span>
                      )}
                    </button>

                    <div className="p-3.5 space-y-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-100 truncate">
                          {video.name}
                        </p>
                        <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                          {formatBytes(video.sizeBytes)} · MP4
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void playVideoAd(video.id)}
                          className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0B0E11] text-xs font-semibold"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          <span>{isActive ? 'Restart' : 'Play Full-Screen'}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${video.name}`}
                          onClick={() => void handleDelete(video.id, video.name)}
                          className="p-2 rounded-md bg-red-500/15 hover:bg-red-500/25 text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Local Video Preview */}
        <aside className="bg-[#12161C] border border-[#222A36] rounded-lg p-4 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">Clip Preview</h3>
          {previewUrl ? (
            <video
              key={previewUrl}
              src={previewUrl}
              controls
              className="w-full rounded-md bg-black aspect-video"
            />
          ) : (
            <div className="aspect-video bg-[#0B0E11] rounded-md flex items-center justify-center text-xs text-slate-500 px-4 text-center">
              Click any video thumbnail to preview it here before sending it on air.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
