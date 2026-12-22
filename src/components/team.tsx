import React, { useEffect, useState } from 'react';
import { Users, Link as LinkIcon, Check, Copy, Share2, Flag, QrCode, Download, X } from 'lucide-react';
import QRCode from 'qrcode';
import { User } from '../types/auth';
import { api } from '../services/api';

const referralTemplateUrl = '/images/referral-invite-template.png';

const loadImage = (src: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error(`Unable to load image: ${src}`));
  image.src = src;
});

interface TeamTabProps {
  user: User;
  onNavigateMarathon: () => void;
}

export const TeamTab: React.FC<TeamTabProps> = ({ user, onNavigateMarathon }) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showReferralQr, setShowReferralQr] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [referralActionError, setReferralActionError] = useState('');
  const [isDownloadingQr, setIsDownloadingQr] = useState(false);
  const [directTeamCount, setDirectTeamCount] = useState<number | null>(null);
  const [referralRewards, setReferralRewards] = useState<number | null>(null);
  const [statsError, setStatsError] = useState('');

  useEffect(() => {
    let active = true;
    setDirectTeamCount(null);
    setReferralRewards(null);
    setStatsError('');

    api.getReferralStats()
      .then((stats) => {
        if (!active) return;
        setDirectTeamCount(stats.directTeamCount);
        setReferralRewards(stats.referralRewards);
        setStatsError('');
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error('[Team Referral Stats Error]', error);
        setStatsError('Referral statistics could not be loaded.');
      });

    return () => {
      active = false;
    };
  }, [user.id]);

  const referralCode = user.referralCode || 'NT723906';
  const inviteLink = `https://www.stepm.fun/register/${referralCode}`;
  const shareMessage = `👟💙 Hey everyone! I've joined STEPORA MOVEMENT, a platform where you can stay active, track your movement, and earn rewards along the way!

Why not join me? Let's stay healthy, keep moving, and grow together! 🚀

Come check it out and sign up here:
🔗 ${inviteLink}

Let's make every move matter! 💙`;
  const xShareMessage = `👟💙 Join me on **STEPORA MOVEMENT!** Track your activities, stay active, and earn rewards along the way! 🚀

Let's move and grow together!

🔗 Join here: ${inviteLink}

#SteporaMovement #MakeEveryMoveMatter`;

  useEffect(() => {
    if (!showReferralQr) return;

    let active = true;
    setQrDataUrl('');
    setReferralActionError('');
    QRCode.toDataURL(inviteLink, {
      width: 360,
      margin: 1,
      errorCorrectionLevel: 'H',
      color: { dark: '#07132C', light: '#FFFFFF' },
    })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error('[Referral QR Error]', error);
        setReferralActionError('The referral QR code could not be generated.');
      });

    return () => {
      active = false;
    };
  }, [inviteLink, showReferralQr]);

  const handleCopyCode = () => {
    navigator.clipboard.writeText(referralCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(inviteLink);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleDownloadQr = async () => {
    if (!qrDataUrl) return;

    setIsDownloadingQr(true);
    setReferralActionError('');
    try {
      const [background, qrImage] = await Promise.all([
        loadImage(referralTemplateUrl),
        loadImage(qrDataUrl),
      ]);
      const canvas = document.createElement('canvas');
      canvas.width = background.naturalWidth;
      canvas.height = background.naturalHeight;

      const context = canvas.getContext('2d');
      if (!context) throw new Error('Unable to create the referral card canvas.');

      context.drawImage(background, 0, 0);

      const qrSize = Math.round(canvas.width * 0.37);
      const qrX = Math.round((canvas.width - qrSize) / 2);
      const qrY = Math.round(canvas.height * 0.425);
      context.drawImage(qrImage, qrX, qrY, qrSize, qrSize);

      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.font = `bold ${Math.round(canvas.width * 0.039)}px sans-serif`;
      context.fillStyle = '#FFFFFF';
      context.shadowColor = '#00CFFF';
      context.shadowBlur = 10;
      context.fillText(referralCode, canvas.width / 2, canvas.height * 0.844, canvas.width * 0.6);
      context.shadowBlur = 0;

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => {
          if (result) resolve(result);
          else reject(new Error('Unable to create the referral card download.'));
        }, 'image/png');
      });
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `stepora-referral-${referralCode.replace(/[^a-zA-Z0-9-_]/g, '')}.png`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    } catch (error) {
      console.error('[Referral QR Download Error]', error);
      setReferralActionError('The referral card could not be downloaded. Please try again.');
    } finally {
      setIsDownloadingQr(false);
    }
  };

  const openSocialShare = (platform: 'facebook' | 'x') => {
    const url = platform === 'facebook'
      ? `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(inviteLink)}&quote=${encodeURIComponent(shareMessage)}`
      : `https://twitter.com/intent/tweet?text=${encodeURIComponent(xShareMessage)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center gap-2 border-b border-[#1E3A78] pb-3">
        <Users className="w-5 h-5 text-cyan-400" />
        <h3 className="text-base font-extrabold text-white">Team & Referral Pass</h3>
      </div>

      <button
        type="button"
        onClick={onNavigateMarathon}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-3 text-xs font-black tracking-wide text-[#08132B] transition-colors hover:bg-cyan-300 active:scale-[0.99]"
      >
        <Flag className="h-4 w-4" />
        VIEW MARATHON PREVIEW
      </button>

      {/* Your Personal Referral Pass Card */}
      <div className="bg-gradient-to-br from-[#0F224A] via-[#142B5B] to-[#1E4BA8] border border-[#2459C4]/40 rounded-2xl p-4 sm:p-5 text-white shadow-xl relative overflow-hidden">
        <div className="absolute -top-10 -right-10 w-32 h-32 rounded-full bg-cyan-400/10 blur-xl pointer-events-none" />
        
        <div className="flex items-center gap-2 mb-2">
          <div className="p-1.5 rounded-lg bg-white/10 text-cyan-300">
            <Users className="w-4 h-4" />
          </div>
          <h4 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-white">
            Your Personal Referral Pass
          </h4>
        </div>
        <p className="text-[11px] text-blue-100/80 mb-3.5 leading-relaxed">
          Share your unique 6-digit referral code or invite link. On an invited member’s first runner purchase, the direct inviter earns 20% of the purchase value, the second generation earns 10%, and the third generation earns 5%. For each repeat runner purchase, the direct inviter earns ₱50.
        </p>

        {/* Referral Code Box */}
        <div className="bg-white/10 border border-white/20 rounded-xl p-3 flex items-center justify-between mb-2.5">
          <div>
            <span className="text-[10px] uppercase font-bold text-cyan-300 block">Referral Code</span>
            <span className="text-base sm:text-lg font-mono font-black tracking-widest text-white">
              {referralCode}
            </span>
          </div>
          <button
            type="button"
            onClick={handleCopyCode}
            className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-[#142B5B] text-xs font-bold flex items-center gap-1 transition-all active:scale-95"
          >
            {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
          </button>
        </div>

        {/* Invitation URL Box */}
        <div className="bg-black/25 border border-white/15 rounded-xl p-3 flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2">
            <LinkIcon className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
            <span className="text-xs font-mono text-blue-100 truncate">
              {inviteLink}
            </span>
          </div>
          <button
            type="button"
            onClick={handleCopyLink}
            className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#091530] text-xs font-black flex items-center gap-1 transition-all active:scale-95 flex-shrink-0"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
            <span>{copiedLink ? 'Copied!' : 'Copy Link'}</span>
          </button>
        </div>
        <button
          type="button"
          onClick={() => setShowReferralQr(true)}
          className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-300/40 bg-cyan-300/10 px-3 py-2.5 text-xs font-black text-cyan-100 transition-colors hover:bg-cyan-300/20"
        >
          <QrCode className="h-4 w-4" />
          SHOW REFERRAL QR & SHARE
        </button>
      </div>

      {/* Team Statistics Grid */}
      <div className="grid grid-cols-3 gap-2.5 text-center">
        <div className="bg-[#0D204A] border border-[#1E3E80] rounded-xl p-3">
          <span className="text-[10px] font-bold text-blue-200/70 uppercase block">DIRECT TEAM</span>
          <span className="text-base font-black font-mono text-white mt-1 block">
            {directTeamCount === null ? '—' : directTeamCount}
          </span>
        </div>
        <div className="bg-[#0D204A] border border-[#1E3E80] rounded-xl p-3">
          <span className="text-[10px] font-bold text-blue-200/70 uppercase block">TEAM VOLUME</span>
          <span className="text-base font-black font-mono text-cyan-300 mt-1 block">₱0.00</span>
        </div>
        <div className="bg-[#0D204A] border border-[#1E3E80] rounded-xl p-3">
          <span className="text-[10px] font-bold text-blue-200/70 uppercase block">REFERRAL REWARD</span>
          <span className="text-base font-black font-mono text-emerald-300 mt-1 block">
            {referralRewards === null ? '—' : `₱${referralRewards.toFixed(2)}`}
          </span>
        </div>
      </div>
      {statsError && (
        <p role="alert" className="text-xs text-rose-300">{statsError}</p>
      )}

      {showReferralQr && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-[#020817]/80 p-4 backdrop-blur-sm"
          onClick={() => setShowReferralQr(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="referral-qr-title"
            className="my-auto max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto rounded-2xl border border-[#2459C4]/50 bg-[#0A1733] p-5 text-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h4 id="referral-qr-title" className="text-base font-extrabold">Your Referral QR</h4>
                <p className="mt-1 text-xs text-blue-200/75">Scan to join STEPORA MOVEMENT</p>
              </div>
              <button
                type="button"
                aria-label="Close referral QR"
                onClick={() => setShowReferralQr(false)}
                className="rounded-lg p-2 text-blue-200 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="relative mx-auto w-full max-w-[320px] overflow-hidden rounded-xl bg-[#07132C]">
              <img
                src={referralTemplateUrl}
                alt="STEPORA MOVEMENT referral invite card"
                className="block h-auto w-full"
              />
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code for referral link ${inviteLink}`}
                  className="absolute"
                  style={{ left: '31.5%', top: '42.5%', width: '37%' }}
                />
              ) : (
                <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded bg-white/90 px-2 py-1 text-center text-xs font-semibold text-slate-700">
                  Creating your QR code…
                </span>
              )}
              <span
                className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap font-bold text-white"
                style={{ top: '84.4%', fontSize: 'clamp(10px, 3.9vw, 15px)', textShadow: '0 0 8px #00CFFF' }}
              >
                {referralCode}
              </span>
            </div>

            <div className="mt-3 rounded-xl border border-white/10 bg-white/5 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">Referral link</p>
              <p className="mt-1 break-all font-mono text-xs text-blue-100">{inviteLink}</p>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => openSocialShare('facebook')}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-[#1877F2] px-2 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#0D65D9]"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 fill-current">
                  <path d="M13.5 21v-8.2h2.8l.4-3.2h-3.2V7.5c0-.9.3-1.5 1.6-1.5h1.7V3.1c-.3 0-1.4-.1-2.6-.1-2.6 0-4.4 1.6-4.4 4.5v2.1H7v3.2h2.8V21h3.7Z" />
                </svg>
                Facebook
              </button>
              <button
                type="button"
                onClick={() => openSocialShare('x')}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-black px-2 py-2.5 text-xs font-bold text-white transition-colors hover:bg-slate-800"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current">
                  <path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3L12 14.6 5.5 22H2.4l7.3-8.4L1.8 2h6.5l4.5 6.8L18.9 2Zm-1.1 18h1.7L7.3 3.9H5.5L17.8 20Z" />
                </svg>
                X
              </button>
              <button
                type="button"
                onClick={handleDownloadQr}
                disabled={!qrDataUrl || isDownloadingQr}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-cyan-300 px-2 py-2.5 text-xs font-bold text-[#07132C] transition-colors hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {isDownloadingQr ? 'Saving…' : 'Download'}
              </button>
            </div>
            {referralActionError && (
              <p role="alert" className="mt-3 text-xs text-rose-300">{referralActionError}</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

export default TeamTab;
