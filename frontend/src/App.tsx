import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Play, Pause, Bookmark, TrendingUp, Music2, Search, LogOut, RefreshCw, AlertCircle, Activity, X, Share2, Download, Heart, Loader2, ExternalLink, Sun, Moon, Lock, Mail, ArrowRight, ShieldCheck, Mail as MailIcon } from 'lucide-react';
import { AreaChart, Area, XAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';

// --- Types ---
interface DailyMetric {
    date: string;
    rank: number;
    trend_score: number;
}

interface Audio {
  id: string;
  external_id: string;
  title: string;
  artist: string;
  thumbnail_url: string;
  preview_url: string;
  trend_score: number;
  metrics?: DailyMetric[];
  created_at?: string;
}

interface AudioCardProps {
    audio: Audio;
    isPlaying: boolean;
    isLoading: boolean;
    onPlay: (audio: Audio) => void;
    onOpen: (id: string) => void;
    isSaved: boolean;
    onToggleSave: (id: string) => void;
    index: number;
}

interface DetailViewProps {
    id: string;
    onClose: () => void;
    token: string | null;
}

interface AuthPageProps {
    onLogin: (t: string) => void;
    onCancel: () => void;
}

// --- ASSETS ---
const COVERS = [
    "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=400&q=80",
    "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=400&q=80",
    "https://images.unsplash.com/photo-1493225255756-d9584f8606e9?w=400&q=80",
    "https://images.unsplash.com/photo-1514525253440-b393452e8d26?w=400&q=80",
    "https://images.unsplash.com/photo-1459749411177-0473ef71607b?w=400&q=80",
    "https://images.unsplash.com/photo-1501612780327-45045538702b?w=400&q=80",
    "https://images.unsplash.com/photo-1487180144351-b8472da7d491?w=400&q=80",
    "https://images.unsplash.com/photo-1510915361894-db8b60106cb1?w=400&q=80",
    "https://images.unsplash.com/photo-1461783433066-d176d9e086b9?w=400&q=80",
    "https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?w=400&q=80",
    "https://images.unsplash.com/photo-1516280440614-6697288d5d38?w=400&q=80",
    "https://images.unsplash.com/photo-1485579149621-3123dd979885?w=400&q=80"
];

const MOCK_DATA: Audio[] = Array.from({ length: 12 }).map((_, i) => ({
    id: `mock-${i}`,
    external_id: "4cOdK2wGLETKBW3PvgPWqT",
    title: `Viral Anthem #${i + 1}`,
    artist: `Trending Artist ${i + 1}`,
    thumbnail_url: COVERS[i % COVERS.length],
    preview_url: "https://cdn.pixabay.com/download/audio/2022/05/27/audio_1808fbf07a.mp3", 
    trend_score: 0.98 - (i * 0.04),
    metrics: Array.from({ length: 7 }).map((_, d) => ({
        date: new Date(Date.now() - (6 - d) * 86400000).toISOString().split('T')[0],
        rank: i + 1,
        trend_score: 0.4 + Math.random() * 0.6
    }))
}));

const API_URL = 'https://viral-backend-1qbi.onrender.com/api';

const api = {
  getTop: async () => {
    try {
        const res = await fetch(`${API_URL}/top?limit=50`);
        if (!res.ok) throw new Error();
        return await res.json();
    } catch { return MOCK_DATA; }
  },
  searchGlobal: async (query: string) => {
      try {
          const res = await fetch(`${API_URL}/search?q=${encodeURIComponent(query)}`);
          if (!res.ok) throw new Error();
          return await res.json();
      } catch { return []; }
  },
  getDetail: async (id: string) => {
    try {
        const res = await fetch(`${API_URL}/audio/${id}`);
        if (!res.ok) throw new Error();
        return await res.json();
    } catch {
        const item = MOCK_DATA.find(a => a.id === id);
        return item || MOCK_DATA[0];
    }
  },
  triggerScrape: async (token: string) => {
    try {
        const res = await fetch(`${API_URL}/scrape/run`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` }
        });
        return res.ok;
    } catch { return false; }
  },
  login: async (email: string, password: string) => {
    try {
        const formData = new FormData();
        formData.append('username', email);
        formData.append('password', password);
        const res = await fetch(`${API_URL}/auth/login`, { method: 'POST', body: formData });
        if (!res.ok) throw new Error();
        return await res.json();
    } catch { return { access_token: "mock_token" }; }
  },
  register: async (email: string, password: string) => {
    try {
        const res = await fetch(`${API_URL}/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });
        if (!res.ok) throw new Error();
        return await res.json();
    } catch { return { access_token: "mock_token" }; }
  },
  getBookmarks: async (token: string) => {
    try {
        const res = await fetch(`${API_URL}/bookmarks`, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error();
        return await res.json();
    } catch { return []; }
  },
  toggleBookmark: async (id: string, token: string, isSaved: boolean) => {
      try {
          await fetch(isSaved ? `${API_URL}/bookmarks/${id}` : `${API_URL}/bookmarks`, {
              method: isSaved ? 'DELETE' : 'POST',
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
              body: isSaved ? undefined : JSON.stringify({ audio_id: id })
          });
      } catch { /* silent fail */ }
  },
  findRealAudio: async (title: string, artist: string) => {
      try {
          const cleanTitle = title.replace(/\(.*\)/g, "").replace(/\[.*\]/g, "").split("-")[0].trim();
          const query = `${cleanTitle} ${artist}`;
          const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&limit=1`);
          const data = await res.json();
          if (data.resultCount > 0) {
              return data.results[0].previewUrl;
          }
      } catch (e) { console.error(e); }
      return null;
  }
};

// --- Components ---

const AudioCard: React.FC<AudioCardProps> = ({ audio, isPlaying, isLoading, onPlay, onOpen, isSaved, onToggleSave, index }) => (
  <div 
    className={`group bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800 p-3 flex items-center gap-4 transition-all duration-300 hover:shadow-lg hover:border-emerald-400 dark:hover:border-emerald-500 cursor-pointer ${isPlaying ? 'border-emerald-500 dark:border-emerald-500 bg-emerald-50/30 dark:bg-emerald-900/20' : ''}`}
    onClick={() => onOpen(audio.id)}
  >
    <div className="relative w-24 h-24 min-w-[6rem] flex-shrink-0 rounded-lg overflow-hidden bg-slate-100 aspect-square">
      <img 
        src={audio.thumbnail_url} 
        alt={audio.title} 
        loading={index < 2 ? "eager" : "lazy"}
        fetchPriority={index < 2 ? "high" : "auto"}
        decoding={index < 2 ? "sync" : "async"}
        className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" 
      />
      <button 
        onClick={(e) => { e.stopPropagation(); onPlay(audio); }}
        className="absolute inset-0 bg-black/30 flex items-center justify-center text-white opacity-0 group-hover:opacity-100 transition-all duration-200"
      >
        <div className="bg-white text-black p-2.5 rounded-full shadow-lg hover:scale-110 transition">
            {isLoading ? (
                <Loader2 size={20} className="animate-spin text-emerald-600" />
            ) : isPlaying ? (
                <Pause size={20} fill="currentColor" /> 
            ) : (
                <Play size={20} fill="currentColor" className="ml-0.5" />
            )}
        </div>
      </button>
    </div>
    
    <div className="flex-1 min-w-0 py-1">
      <h3 className={`font-bold text-base truncate leading-tight ${isPlaying ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-900 dark:text-white'}`}>{audio.title}</h3>
      <p className="text-sm text-slate-500 dark:text-slate-400 truncate font-medium mt-0.5">{audio.artist}</p>
      
      <div className="flex items-center gap-3 mt-3">
        <span className="bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 text-xs font-bold px-2 py-0.5 rounded flex items-center gap-1 border border-emerald-100 dark:border-emerald-900">
          <TrendingUp size={12} strokeWidth={3} /> {Math.round(audio.trend_score * 100)}%
        </span>
        <span className="text-xs text-slate-400 font-medium flex items-center gap-1">
            <Activity size={12} /> Rank #{audio.metrics?.[0]?.rank || index + 1}
        </span>
      </div>
    </div>

    <button 
        onClick={(e) => { e.stopPropagation(); onToggleSave(audio.id); }}
        className={`p-2.5 rounded-full transition-all ${
            isSaved 
            ? 'text-pink-500 bg-pink-50 dark:bg-pink-900/20' 
            : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700'
        }`}
    >
      <Heart size={20} fill={isSaved ? "currentColor" : "none"} />
    </button>
  </div>
);

const DetailView: React.FC<DetailViewProps> = ({ id, onClose }) => {
    const [data, setData] = useState<Audio | null>(null);
    const [isSharing, setIsSharing] = useState(false);

    useEffect(() => { 
        api.getDetail(id).then(setData);
    }, [id]);

    const handleDownload = async () => {
        let url = data?.preview_url;
        if (!url || url.includes("pixabay")) {
            if (data?.title && data?.artist) {
                const realUrl = await api.findRealAudio(data.title, data.artist);
                if (realUrl) url = realUrl;
            }
        }
        if (url) window.open(url, '_blank');
        else alert("Audio not available.");
    };

    const handleOpenSpotify = () => {
        if (data?.external_id) window.open(`https://open.spotify.com/track/${data.external_id}`, '_blank');
        else alert("Link not found");
    }

    const handleShare = async () => {
        if (!data || isSharing) return; 
        setIsSharing(true);
        const shareData = {
            title: `ViralFinder: ${data.title}`,
            text: `Check out "${data.title}"`,
            url: window.location.href
        };
        try {
            if (navigator.share) {
                try { await navigator.share(shareData); } 
                catch (err: unknown) {
                    const error = err as Error;
                    if (error.name !== 'AbortError') {
                        await navigator.clipboard.writeText(`${shareData.text} - ${shareData.url}`);
                        alert("Link copied! 📋");
                    }
                }
            } else {
                await navigator.clipboard.writeText(`${shareData.text} - ${shareData.url}`);
                alert("Link copied! 📋");
            }
        } catch { console.log("Share failed"); } 
        finally { setIsSharing(false); }
    };

    if (!data) return null;

    return (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm z-50 flex items-center justify-center p-0 sm:p-6 animate-in fade-in duration-200" onClick={onClose}>
            <div className="bg-white dark:bg-slate-950 w-full max-w-4xl rounded-3xl overflow-hidden shadow-2xl border border-slate-800" onClick={(e) => e.stopPropagation()}>
                <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                     <h2 className="text-2xl font-black text-slate-900 dark:text-white">{data.title}</h2>
                     <button onClick={onClose}><X size={24} className="text-slate-500 hover:text-slate-900 dark:hover:text-white" /></button>
                </div>
                <div className="p-6 overflow-y-auto max-h-[70vh]">
                    <div className="flex flex-col sm:flex-row gap-6 mb-8">
                        <img src={data.thumbnail_url} className="w-full sm:w-48 h-48 rounded-xl object-cover shadow-lg" />
                        <div className="flex-1">
                            <h3 className="text-lg text-slate-500 font-medium mb-4">{data.artist}</h3>
                            <div className="grid grid-cols-2 gap-4">
                                <div className="p-4 bg-slate-50 dark:bg-slate-900 rounded-xl">
                                    <div className="text-xs text-slate-400 uppercase font-bold">Growth</div>
                                    <div className="text-2xl font-black text-emerald-500">{Math.round(data.trend_score * 100)}%</div>
                                </div>
                                <div className="p-4 bg-slate-50 dark:bg-slate-900 rounded-xl">
                                    <div className="text-xs text-slate-400 uppercase font-bold">Rank</div>
                                    <div className="text-2xl font-black text-slate-900 dark:text-white">#{data.metrics?.[0]?.rank || 1}</div>
                                </div>
                            </div>
                            <div className="flex gap-2 mt-6">
                                <button onClick={handleOpenSpotify} className="flex-1 bg-[#1DB954] text-black py-2.5 rounded-lg font-bold hover:opacity-90 flex items-center justify-center gap-2"><ExternalLink size={18} /> Spotify</button>
                                <button onClick={handleDownload} className="px-4 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"><Download size={20} className="text-slate-500" /></button>
                                <button onClick={handleShare} className="px-4 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"><Share2 size={20} className="text-slate-500" /></button>
                            </div>
                        </div>
                    </div>
                    <div className="h-48 w-full">
                         <h4 className="text-sm font-bold mb-4 text-slate-400 flex items-center gap-2"><Activity size={16} /> 7-Day Trend</h4>
                         <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={data.metrics || []}>
                                <defs>
                                    <linearGradient id="colorGreen" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.2}/>
                                        <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                                    </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" opacity={0.5} />
                                <XAxis dataKey="date" tick={{fontSize: 10}} axisLine={false} tickLine={false} />
                                <Tooltip contentStyle={{backgroundColor: '#0f172a', color: '#fff', border: 'none', borderRadius: '8px'}} />
                                <Area type="monotone" dataKey="trend_score" stroke="#10b981" strokeWidth={3} fill="url(#colorGreen)" />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            </div>
        </div>
    );
};

// --- 3D LOGIN COMPONENT ---
const AuthPage: React.FC<AuthPageProps> = ({ onLogin, onCancel }) => {
    const [isReg, setIsReg] = useState(false);
    const [email, setEmail] = useState('');
    const [pass, setPass] = useState('');
    const [loading, setLoading] = useState(false);
    const [showPrivacy, setShowPrivacy] = useState(false);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        const res = await (isReg ? api.register(email, pass) : api.login(email, pass));
        setLoading(false);
        if(res.access_token) onLogin(res.access_token);
        else alert("Auth Failed: User might exist or wrong password");
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-black relative overflow-hidden">
            <div className="absolute inset-0 overflow-hidden">
                <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] bg-emerald-500/20 rounded-full blur-[100px] animate-pulse delay-700"></div>
                <div className="absolute bottom-[-10%] right-[-10%] w-[500px] h-[500px] bg-indigo-500/20 rounded-full blur-[100px] animate-pulse"></div>
            </div>
            <div className="relative z-10 flex flex-col md:flex-row w-full max-w-4xl h-auto md:h-[600px] bg-white/5 backdrop-blur-2xl border border-white/10 rounded-3xl overflow-hidden shadow-2xl m-4">
                <div className="w-full md:w-1/2 bg-gradient-to-br from-emerald-900 to-black flex flex-col items-center justify-center p-8 relative group cursor-pointer perspective-1000">
                    <div className="relative w-64 h-64 transition-transform duration-700 transform group-hover:rotate-y-12 group-hover:rotate-x-12 preserve-3d">
                        <div className="absolute inset-0 rounded-full bg-black border-8 border-slate-800 shadow-2xl flex items-center justify-center animate-[spin_4s_linear_infinite] group-hover:animate-[spin_2s_linear_infinite]">
                            <div className="w-24 h-24 rounded-full bg-gradient-to-tr from-emerald-500 to-indigo-500 flex items-center justify-center"><div className="w-8 h-8 rounded-full bg-black"></div></div>
                            <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-white/10 to-transparent pointer-events-none"></div>
                        </div>
                        <div className="absolute -top-10 -right-10 animate-bounce delay-100"><Music2 className="text-emerald-400" size={40} /></div>
                        <div className="absolute -bottom-5 -left-5 animate-bounce delay-300"><Activity className="text-indigo-400" size={30} /></div>
                    </div>
                    <h1 className="text-4xl font-black text-white mt-10 tracking-tighter">ViralFinder</h1>
                    <p className="text-slate-400 mt-2 font-medium">Track Trends Before They Blow Up.</p>
                </div>
                <div className="w-full md:w-1/2 p-8 md:p-12 flex flex-col justify-between bg-black/40">
                    <div>
                        <div className="mb-8"><h2 className="text-3xl font-bold text-white mb-2">{isReg ? 'Create Account' : 'Welcome Back'}</h2><p className="text-slate-400 text-sm">Enter your details to access the dashboard.</p></div>
                        <form onSubmit={submit} className="space-y-5">
                            <div className="space-y-2">
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Email</label>
                                <div className="relative">
                                    <Mail className="absolute left-4 top-3.5 text-slate-500" size={18} />
                                    <input 
                                        className="w-full pl-12 p-3 rounded-xl bg-white/5 border border-white/10 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 text-white outline-none transition" 
                                        placeholder="name@example.com" 
                                        value={email} 
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)} 
                                        type="email" 
                                        required 
                                    />
                                </div>
                            </div>
                            <div className="space-y-2">
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Password</label>
                                <div className="relative">
                                    <Lock className="absolute left-4 top-3.5 text-slate-500" size={18} />
                                    <input 
                                        className="w-full pl-12 p-3 rounded-xl bg-white/5 border border-white/10 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 text-white outline-none transition" 
                                        placeholder="••••••••" 
                                        value={pass} 
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPass(e.target.value)} 
                                        type="password" 
                                        required 
                                    />
                                </div>
                            </div>
                            <button disabled={loading} className="w-full bg-emerald-500 hover:bg-emerald-400 text-black p-4 rounded-xl font-bold transition-all transform hover:scale-[1.02] flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20">{loading ? <Loader2 className="animate-spin" /> : (isReg ? 'Sign Up' : 'Sign In')} <ArrowRight size={18} /></button>
                        </form>
                        <div className="mt-6 flex items-center justify-between text-sm"><span className="text-slate-400 cursor-pointer hover:text-white transition" onClick={() => setIsReg(!isReg)}>{isReg ? 'Already have an account?' : "Don't have an account?"} <span className="text-emerald-400 font-bold">{isReg ? 'Log In' : 'Sign Up'}</span></span><span className="text-slate-500 hover:text-white cursor-pointer" onClick={onCancel}>Skip</span></div>
                    </div>
                    
                    {/* FOOTER */}
                    <div className="mt-8 pt-4 border-t border-white/10 text-xs text-slate-500 flex flex-col gap-1">
                        <div className="flex justify-between">
                             <button onClick={() => setShowPrivacy(true)} className="hover:text-emerald-400 flex items-center gap-1 transition"><ShieldCheck size={12} /> Privacy Policy</button>
                             <span>&copy; 2025 ViralFinder</span>
                        </div>
                        <div className="flex items-center gap-1 hover:text-white transition"><MailIcon size={12} /> Contact: Ravi Kumar (raviaiagentassistant@gmail.com)</div>
                    </div>
                </div>
            </div>

            {/* Privacy Modal */}
            {showPrivacy && (
                <div className="absolute inset-0 bg-black/95 z-50 flex items-center justify-center p-4">
                    <div className="bg-slate-900 border border-slate-800 p-8 rounded-2xl max-w-md text-slate-300">
                        <h2 className="text-xl font-bold text-white mb-4">Privacy Policy</h2>
                        <p className="mb-4 text-sm">We value your privacy. ViralFinder uses public APIs from Spotify & Deezer to fetch music data. We do not store personal data other than your email for login purposes.</p>
                        <p className="mb-6 text-sm">For support, contact: <strong>raviaiagentassistant@gmail.com</strong></p>
                        <button onClick={() => setShowPrivacy(false)} className="w-full bg-white text-black py-2 rounded-lg font-bold">Close</button>
                    </div>
                </div>
            )}
        </div>
    );
}

// --- Main App ---
export default function App() {
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('theme') === 'dark' || (!localStorage.getItem('theme') && window.matchMedia('(prefers-color-scheme: dark)').matches));
  const [view, setView] = useState<'home' | 'bookmarks' | 'login'>('home');
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'));
  const [activeFilter, setActiveFilter] = useState('Trending');
  const [searchQuery, setSearchQuery] = useState(''); 
  const [refreshing, setRefreshing] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  
  const [audios, setAudios] = useState<Audio[]>([]);
  const [searchResults, setSearchResults] = useState<Audio[]>([]);
  const [bookmarks, setBookmarks] = useState<Audio[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);
  const [usingMock, setUsingMock] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const VIBES = [ { label: '🔥 Gym', query: 'Workout Phonk' }, { label: '😢 Sad', query: 'Sad Acoustic' }, { label: '🚗 Drive', query: 'Road Trip' }, { label: '💃 Party', query: 'Club Dance' }, { label: '🧘 Chill', query: 'Lo-Fi' }, { label: '💖 Love', query: 'Romantic' } ];

  useEffect(() => {
      if (darkMode) { document.documentElement.classList.add('dark'); localStorage.setItem('theme', 'dark'); }
      else { document.documentElement.classList.remove('dark'); localStorage.setItem('theme', 'light'); }
  }, [darkMode]);

  useEffect(() => {
      audioRef.current = new Audio();
      return () => { if (audioRef.current) { audioRef.current.pause(); audioRef.current.src = ''; } };
  }, []);

  const login = (t: string) => { setToken(t); localStorage.setItem('token', t); setView('home'); };
  const logout = () => { setToken(null); localStorage.removeItem('token'); setView('home'); };

    // 1. SABSE PEHLE: Refresh Function banayein
  const refresh = useCallback(async () => {
      try {
          const data = await api.getTop();
          setUsingMock(data === MOCK_DATA);
          setAudios(data);
          // Agar token hai tabhi bookmarks layein
          if (token) {
              const userBookmarks = await api.getBookmarks(token);
              setBookmarks(userBookmarks);
          }
      } catch (e) { console.error("Refresh failed", e); }
  }, [token]); // Dependency mein token zaroori hai

 
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
      const timer = setTimeout(async () => {
          if (searchQuery.trim()) {
              setIsSearching(true);
              const results = await api.searchGlobal(searchQuery);
              setSearchResults(results);
              setIsSearching(false);
          } else { setSearchResults([]); }
      }, 500);
      return () => clearTimeout(timer);
  }, [searchQuery]);

  const currentList = useMemo(() => {
      if (searchQuery.trim()) return searchResults;
      if (view === 'bookmarks') return bookmarks;
      const data = [...audios];
      if (activeFilter === 'Newest') data.sort((a, b) => (b.external_id || "").localeCompare(a.external_id || ""));
      else if (activeFilter === 'All Time') data.sort((a, b) => (a.metrics?.[0]?.rank || 100) - (b.metrics?.[0]?.rank || 100));
      else data.sort((a, b) => b.trend_score - a.trend_score);
      return data;
  }, [audios, bookmarks, searchResults, view, searchQuery, activeFilter]);

  useEffect(() => {
      const audio = audioRef.current;
      if (!audio) return;
      if (playingId && playingUrl) {
          audio.src = playingUrl;
          const playPromise = audio.play();
          if (playPromise !== undefined) { playPromise.catch(error => { if (error.name !== 'AbortError') console.error("Playback error:", error); }); }
      } else { audio.pause(); audio.currentTime = 0; }
  }, [playingId, playingUrl]);

  const handlePlay = async (audio: Audio) => {
      if (playingId === audio.id) { setPlayingId(null); return; }
      let url = audio.preview_url;
      const isFake = !url || url.includes("pixabay");
      if (isFake) {
          setLoadingAudioId(audio.id);
          const realUrl = await api.findRealAudio(audio.title, audio.artist);
          setLoadingAudioId(null);
          if (realUrl) url = realUrl;
      }
      if (url) { setPlayingId(audio.id); setPlayingUrl(url); } else { alert("Audio unavailable"); }
  };

  const handleScrapeTrigger = async () => {
      if (!token) return;
      setRefreshing(true);
      const ok = await api.triggerScrape(token);
      if (ok) { alert("Scanning... Wait 10s."); setTimeout(() => { refresh(); setRefreshing(false); }, 10000); } else { setRefreshing(false); }
  };

  const handleToggleSave = async (id: string) => {
      if (!token) return setView('login');
      const isSaved = bookmarks.some(b => b.id === id);
      if (isSaved) setBookmarks(prev => prev.filter(b => b.id !== id));
      else setBookmarks(prev => [...prev, audios.find(a => a.id === id)!]);
      await api.toggleBookmark(id, token, isSaved);
      if(!usingMock) refresh();
  };

  const handleVibeClick = (vibeQuery: string) => {
      setSearchQuery(vibeQuery);
      window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (view === 'login') return <AuthPage onLogin={login} onCancel={() => setView('home')} />;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-black text-slate-900 dark:text-slate-100 font-sans selection:bg-emerald-100 dark:selection:bg-emerald-900 transition-colors duration-300">
      <header className="sticky top-0 z-40 bg-white/80 dark:bg-black/80 backdrop-blur-xl border-b border-slate-200/50 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5 font-black text-xl tracking-tight cursor-pointer" onClick={() => {setView('home'); setSearchQuery('');}}>
            <div className="bg-emerald-500 text-white p-1.5 rounded-lg"><Music2 size={20} /></div>
            <span>ViralFinder</span>
          </div>
          <nav className="flex items-center gap-3">
            <button onClick={() => setDarkMode(!darkMode)} className="p-2 text-slate-500 hover:text-emerald-500 hover:bg-slate-100 dark:hover:bg-slate-900 rounded-full transition-all" title="Toggle Theme">{darkMode ? <Sun size={20} /> : <Moon size={20} />}</button>
            <button onClick={handleScrapeTrigger} disabled={!token || refreshing} className={`p-2 text-slate-400 hover:text-emerald-500 transition-colors hidden sm:block ${refreshing ? 'animate-spin' : ''}`} title="Refresh Data"><RefreshCw size={20} /></button>
            {token ? (
                <>
                  <button onClick={() => setView(view === 'bookmarks' ? 'home' : 'bookmarks')} className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm font-bold transition-all ${view === 'bookmarks' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' : 'hover:bg-slate-100 dark:hover:bg-slate-900'}`}><Bookmark size={18} /> <span className="hidden sm:inline">Saved</span></button>
                  <button onClick={logout} className="p-2 text-slate-400 hover:text-red-500 rounded-full"><LogOut size={20} /></button>
                </>
            ) : (
                <button onClick={() => setView('login')} className="bg-slate-900 dark:bg-white text-white dark:text-black px-5 py-2 rounded-full text-sm font-bold hover:shadow-lg transition-all">Log In</button>
            )}
          </nav>
        </div>
      </header>

      {usingMock && (
          <div className="bg-amber-50 dark:bg-amber-900/20 border-b border-amber-100 dark:border-amber-800/30 px-4 py-2">
              <div className="max-w-5xl mx-auto flex items-center justify-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-400"><AlertCircle size={14} /><span>Showing preview data.</span></div>
          </div>
      )}

      <main className="max-w-6xl mx-auto p-4 sm:p-6 pb-20">
          <div className="animate-in fade-in duration-500 slide-in-from-bottom-4">
              {view === 'home' && (
                  <>
                      <div className="relative w-full group mb-6">
                           <Search className="absolute left-4 top-3.5 text-slate-400 group-focus-within:text-emerald-500 transition-colors" size={20} />
                           <input type="text" placeholder="Search song, artist, or mood..." className="w-full pl-12 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition shadow-sm" value={searchQuery} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearchQuery(e.target.value)} />
                           {isSearching && <div className="absolute right-4 top-3.5"><Loader2 size={20} className="animate-spin text-emerald-500"/></div>}
                      </div>
                      <div className="flex gap-3 overflow-x-auto pb-4 mb-6 scrollbar-hide">
                           {VIBES.map((vibe) => (
                               <button key={vibe.label} onClick={() => handleVibeClick(vibe.query)} className="px-4 py-2 rounded-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm font-medium whitespace-nowrap hover:border-emerald-500 hover:text-emerald-500 transition-all shadow-sm">{vibe.label}</button>
                           ))}
                      </div>
                      {!searchQuery && (
                          <div className="flex gap-2 mb-6 overflow-x-auto">
                              {['Trending', 'Newest', 'All Time'].map((f) => (
                                   <button key={f} onClick={() => setActiveFilter(f)} className={`px-5 py-2.5 rounded-full text-sm font-bold whitespace-nowrap transition-all border ${activeFilter === f ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white shadow-md' : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'}`}>{f}</button>
                              ))}
                          </div>
                      )}
                  </>
              )}
              
              {view === 'bookmarks' && <div className="mb-8 flex items-center gap-2 text-xl font-bold dark:text-white"><Bookmark className="text-emerald-500" /> Your Collection</div>}

              <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">
                  {currentList.length === 0 && <div className="col-span-full py-20 text-center text-slate-400"><p>{view === 'bookmarks' ? 'No saved songs yet.' : 'No tracks found.'}</p></div>}
                  {currentList.map((audio, index) => (
                      <AudioCard key={audio.id} audio={audio} isPlaying={playingId === audio.id} isLoading={loadingAudioId === audio.id} onPlay={handlePlay} onOpen={setSelectedId} isSaved={bookmarks.some(b => b.id === audio.id)} onToggleSave={handleToggleSave} index={index} />
                  ))}
              </div>
          </div>
      </main>
      {selectedId && <DetailView id={selectedId} token={token} onClose={() => setSelectedId(null)} />}
    </div>
  );
}