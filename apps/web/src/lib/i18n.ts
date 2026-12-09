import { useSyncExternalStore } from 'react';
import { settings } from './settings';

const bn = {
  home: 'হোম', movies: 'মুভি', series: 'সিরিজ', live: 'লাইভ টিভি', search: 'খুঁজুন', servers: 'সার্ভার', settings: 'সেটিংস',
  play: 'দেখুন', resume: 'চালিয়ে যান', moreInfo: 'বিস্তারিত', back: 'ফিরে যান', seeAll: 'সব দেখুন',
  searchPh: 'মুভি, সিরিজ বা চ্যানেলের নাম লিখুন বা বলুন…', speak: 'বলুন…', listening: 'শুনছি… এখন বলুন', noResults: 'কিছু পাওয়া যায়নি',
  addServer: 'সার্ভার যোগ করুন', addServerHint: 'সার্ভারের লিংক লিখুন (যেমন 172.16.50.4)', add: 'যোগ করুন', checking: 'পরীক্ষা করা হচ্ছে…',
  scanQr: 'QR স্ক্যান', usePhone: 'ফোন দিয়ে যোগ করুন', pairFailed: 'এখন ফোন-সংযোগ চালু করা গেল না, ইন্টারনেট দেখে আবার চেষ্টা করুন', usePhoneHint: 'ফোনের ক্যামেরা দিয়ে এই QR স্ক্যান করুন, তারপর লিংক দিন',
  working: 'চলছে', addToStremio: 'Stremio-তে যোগ করুন', copyLink: 'লিংক কপি', copied: 'লিংক কপি হয়েছে', stremioLocal: 'এই PC-র পুরো লাইব্রেরি', stremioLocalSub: 'এই PC-তে Stremio থাকলে ZUBRO TV-র সব মুভি-সিরিজ সেখানে দেখা যাবে (ZUBRO TV চালু থাকতে হবে)।', stremioOnline: 'অনলাইন (যেকোনো ডিভাইস)', stremioOnlineSub: 'ফোন, TV বা যেকোনো Stremio-তে — আপনার ISP-র নতুন মুভি ও সিরিজ, ZUBRO TV ব্যবহারকারীরা শেয়ার করেন। BDIX লিংক, তাই একই ISP-তে চলে।', bgTrailer: 'ব্যাকগ্রাউন্ডে ট্রেলার', bgTrailerSub: 'ব্যানার আর মুভির পাতায় ট্রেলার / ক্লিপ নিঃশব্দে চলবে (ইন্টারনেট ডাটা বাঁচাতে বন্ধ করুন)', subtitleSetting: 'সাবটাইটেল', subtitleSettingSub: 'ভিডিও শুরু হলে এই ভাষার সাবটাইটেল নিজে চালু হবে (না থাকলে ইংরেজি)। প্লেয়ারে যেকোনো সময় বদলাতে পারবেন।', autoUpdates: 'নিজে নিজে আপডেট হয়', newAppVersion: 'ZUBRO TV-র নতুন ভার্সন এসেছে — একবার নামিয়ে নিন', updateReady: 'ZUBRO TV আপডেট হয়েছে ✨', download: 'নামান', reloadNow: 'এখনই দেখুন', appVersion: 'ভার্সন', nativePlayer: 'ZUBRO প্লেয়ার (সব ফরম্যাট, অডিও ও সাবটাইটেল বদল)', director: 'পরিচালক', cast: 'অভিনয়ে', qrNotFound: 'ছবিতে QR কোড পাওয়া যায়নি, আবার চেষ্টা করুন', qrPhotoHint: 'সার্ভারের QR কোডের একটা ছবি তুলুন', qrTakePhoto: 'ছবি তুলুন', newServersFound: 'টি নতুন সার্ভার পাওয়া গেছে', discovering: 'BDIX সার্ভার খোঁজা হচ্ছে', foundSoFar: 'টি পাওয়া গেছে', findAgain: 'সব সার্ভার আবার খুঁজুন', addMore: 'নিজের জানা সার্ভার থাকলে যোগ করুন (না দিলেও চলবে)', notReachable: 'আপনার ISP থেকে খোলে না', items: 'টি', rescan: 'আবার স্ক্যান', remove: 'মুছুন',
  welcome: 'ZUBRO TV-তে স্বাগতম', welcomeSub: 'আপনার ISP-র সব FTP আর লাইভ টিভি — এক জায়গায়, বিনামূল্যে।',
  findingServers: 'আপনার ইন্টারনেটে কোন কোন সার্ভার চলে খুঁজছি…', found: 'পাওয়া গেছে', start: 'শুরু করুন', skip: 'পরে করব',
  chooseServer: 'সার্ভার ও কোয়ালিটি', episodes: 'পর্ব', episode: 'পর্ব', season: 'সিজন', openExternal: 'VLC / MX Player-এ খুলুন',
  playError: 'এই ভিডিও এখানে চলছে না', tryNext: 'অন্য সার্ভারে চেষ্টা', openSite: 'ওয়েবসাইটে খুলুন', subAudio: 'সাবটাইটেল / অডিও', subtitle: 'সাবটাইটেল', audio: 'অডিও', off: 'বন্ধ', loadSubtitle: 'সাবটাইটেল ফাইল (.srt) যোগ', tracksHint: 'MKV ফাইলের ভেতরের অডিও/সাবটাইটেল ব্রাউজার বদলাতে দেয় না — Android অ্যাপের ZUBRO প্লেয়ারে বা VLC-তে সব পাবেন', close: 'বন্ধ করুন',
  emptyTitle: 'এখনও কিছু নেই', emptySub: 'একটা সার্ভার যোগ করুন — বাকি সব অটোমেটিক হবে।',
  scanning: 'নতুন মুভি খোঁজা হচ্ছে', language: 'ভাষা', share: 'আমার যোগ করা সার্ভার সবার সাথে শেয়ার করুন',
  shareSub: 'শুধু সার্ভারের ঠিকানা যায় — পাসওয়ার্ড/সেশন কখনো না।', hub: 'হাব (PC) ঠিকানা', introSound: 'শুরুর সাউন্ড', introSoundSub: 'অ্যাপ খোলার সময় সিনেমাটিক সাউন্ড', extPlayer: 'সবসময় বাইরের প্লেয়ারে চালান',
  about: 'সম্পর্কে', disclaimer: 'ZUBRO TV নিজে কোনো ভিডিও রাখে না; এটি শুধু আপনার ISP-র সার্ভারগুলো সুন্দরভাবে দেখায়।',
  allChannels: 'সব', tvVoiceHint: 'রিমোটের 🎤 চেপে ধরে নাম বলুন — বা কীবোর্ডে লিখুন', searchPhTv: 'মুভি, সিরিজ বা চ্যানেলের নাম…', liveHintTv: 'চ্যানেল বদলান · ↑ ↓ ধরন · OK চালু · RETURN লুকান', oneAudio: 'এই ভিডিওতে বাছাই করার মতো আর কোনো অডিও পাওয়া যায়নি।', voiceUnavailable: 'এই ডিভাইসে ভয়েস সার্চ চলছে না — নাম টাইপ করে খুঁজুন।', tapSound: 'শব্দ চালু করতে চাপুন', offAir: 'এই চ্যানেলটি এখন বন্ধ আছে। অন্য চ্যানেল দেখুন।', needApp: 'এই ওয়েবসাইট থেকে সরাসরি BDIX সার্ভার খোলা যায় না', needAppSub: 'Android/TV অ্যাপ ইনস্টল করুন অথবা PC-তে ZUBRO TV Hub চালান।',
  added: 'যোগ হয়েছে', partnerFound: 'টি পার্টনার সার্ভারও পাওয়া গেছে', newBadge: 'নতুন', serversOnline: 'টি সার্ভার চালু',
  uploadM3u: 'M3U ফাইল আপলোড', m3uReadError: 'M3U ফাইল পড়া যায়নি', m3uAddedCount: 'টি চ্যানেল যোগ হয়েছে',
  defaultTag: 'ডিফল্ট', disabledStatus: 'বন্ধ রাখা হয়েছে', enabledTag: 'চালু', enableTag: 'চালু করুন', disableTag: 'বন্ধ করুন',
  syncChannels: 'সিঙ্ক', nextChannel: 'পরের চ্যানেল', playVlc: 'VLC-তে চালান',
  channelList: 'চ্যানেল তালিকা', channelsOnlineHint: 'চ্যানেল চালু · CH+ / CH− দিয়ে বদলান',
  searchChannelPh: 'চ্যানেল খুঁজুন (যেমন: Star Jalsha, NTV, 9XM, Sports)…', moreChannels: 'আরও চ্যানেল দেখুন',
  liveSynced: '✓ লাইভ চ্যানেল আপডেট হয়েছে', okForSound: '🔇 OK চেপে সাউন্ড চালু করুন', syncChannelsLong: 'চ্যানেল সিঙ্ক করুন',
};
type Dict = typeof bn;
const en: Dict = {
  home: 'Home', movies: 'Movies', series: 'Series', live: 'Live TV', search: 'Search', servers: 'Servers', settings: 'Settings',
  play: 'Play', resume: 'Resume', moreInfo: 'More info', back: 'Back', seeAll: 'See all',
  searchPh: 'Type or say a movie, series or channel…', speak: 'Speak…', listening: 'Listening… speak now', noResults: 'Nothing found',
  addServer: 'Add server', addServerHint: 'Server link (e.g. 172.16.50.4)', add: 'Add', checking: 'Checking…',
  scanQr: 'Scan QR', usePhone: 'Add with phone', pairFailed: "Couldn't start phone pairing. Check internet and try again", usePhoneHint: 'Scan this QR with your phone camera, then paste the link',
  working: 'Online', addToStremio: 'Add to Stremio', copyLink: 'Copy link', copied: 'Link copied', stremioLocal: "This PC's full library", stremioLocalSub: 'If Stremio is on this PC, every ZUBRO TV movie & series shows up there (keep ZUBRO TV running).', stremioOnline: 'Online (any device)', stremioOnlineSub: "Phone, TV or any Stremio — your ISP's newest movies & series, shared by ZUBRO TV users. BDIX links, so they play on the same ISP.", bgTrailer: 'Trailers in the background', bgTrailerSub: 'Silent trailers / clips behind the banner and title pages (turn off to save data)', subtitleSetting: 'Subtitles', subtitleSettingSub: 'This language turns on by itself when a video starts (else English). Change it any time in the player.', autoUpdates: 'updates automatically', newAppVersion: 'A new version of ZUBRO TV is out — please download it once', updateReady: 'ZUBRO TV has been updated ✨', download: 'Download', reloadNow: 'Show now', appVersion: 'Version', nativePlayer: 'ZUBRO player (all formats, audio & subtitle switching)', director: 'Director', cast: 'Cast', qrNotFound: 'No QR code found in the photo, try again', qrPhotoHint: "Take a photo of the server's QR code", qrTakePhoto: 'Take photo', newServersFound: 'new servers found', discovering: 'Looking for BDIX servers', foundSoFar: 'found', findAgain: 'Search all servers again', addMore: 'Know another server? Add it (optional)', notReachable: 'Not reachable from your ISP', items: 'titles', rescan: 'Rescan', remove: 'Remove',
  welcome: 'Welcome to ZUBRO TV', welcomeSub: 'Every FTP and live TV server on your ISP — in one place, free.',
  findingServers: 'Finding servers that work on your internet…', found: 'Found', start: 'Start watching', skip: 'Later',
  chooseServer: 'Server & quality', episodes: 'Episodes', episode: 'Episode', season: 'Season', openExternal: 'Open in VLC / MX Player',
  playError: "This video can't play here", tryNext: 'Try another server', openSite: 'Open website', subAudio: 'Subtitles / Audio', subtitle: 'Subtitles', audio: 'Audio', off: 'Off', loadSubtitle: 'Add subtitle file (.srt)', tracksHint: "Browsers can't switch audio/subtitles inside MKV files — the ZUBRO TV Android player or VLC can", close: 'Close',
  emptyTitle: 'Nothing here yet', emptySub: 'Add one server — everything else is automatic.',
  scanning: 'Looking for new titles', language: 'Language', share: 'Share servers I add with everyone',
  shareSub: 'Only the server address is shared — never passwords or sessions.', hub: 'Hub (PC) address', introSound: 'Intro sound', introSoundSub: 'Cinematic sound when the app starts', extPlayer: 'Always use external player',
  about: 'About', disclaimer: 'ZUBRO TV stores no videos; it only shows the servers your ISP already provides.',
  allChannels: 'All', tvVoiceHint: 'Hold the remote\'s 🎤 and say the name — or type it', searchPhTv: 'Movie, series or channel name…', liveHintTv: 'change channel · ↑ ↓ category · OK play · RETURN hide', oneAudio: 'No other audio track found in this video.', voiceUnavailable: "Voice search isn't available on this device — type the name instead.", tapSound: 'Tap for sound', offAir: 'This channel is off air right now. Try another one.', needApp: "This website can't open BDIX servers directly", needAppSub: 'Install the Android/TV app or run ZUBRO TV Hub on a PC.',
  added: 'Added', partnerFound: 'partner servers found too', newBadge: 'NEW', serversOnline: 'servers online',
  uploadM3u: 'Upload M3U file', m3uReadError: 'Could not read M3U file', m3uAddedCount: 'channels added',
  defaultTag: 'Default', disabledStatus: 'Disabled', enabledTag: 'Active', enableTag: 'Enable', disableTag: 'Disable',
  syncChannels: 'Sync', nextChannel: 'Next channel', playVlc: 'Open in VLC',
  channelList: 'Channel list', channelsOnlineHint: 'channels live · CH+ / CH− to zap',
  searchChannelPh: 'Search channels (e.g. Star Jalsha, NTV, Sports)…', moreChannels: 'Load more channels',
  liveSynced: '✓ Live channels updated', okForSound: '🔇 Press OK for sound', syncChannelsLong: 'Sync channels',
};

export type TKey = keyof Dict;
export const t = (k: TKey) => (settings.get().lang === 'en' ? en : bn)[k];

export function useLang() {
  return useSyncExternalStore(settings.subscribe, () => settings.get().lang);
}
