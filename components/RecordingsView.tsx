
import React, { useState, useEffect, useRef } from 'react';
import { InteractionData, GenesysCredentials, AgentPerformance } from '../types';
import { fetchRecordingMediaUrl, searchInteractions, fetchMonitorRecordings, MonitorRecording } from '../services/genesysService';

interface Props {
  agents: AgentPerformance[];
  creds: GenesysCredentials;
  actualRegion: string;
}

const RecordingsView: React.FC<Props> = ({ agents, creds, actualRegion }) => {
  const [searchMode, setSearchMode] = useState<'agent' | 'caller' | 'monitor'>('agent');
  const [selectedAgentName, setSelectedAgentName] = useState<string>('');
  const [callerNumber, setCallerNumber] = useState<string>('');
  const [searchDate, setSearchDate] = useState<string>(new Date().toISOString().split('T')[0]);
  
  const [searchResults, setSearchResults] = useState<InteractionData[]>([]);
  const [monitorResults, setMonitorResults] = useState<MonitorRecording[]>([]);
  const [foundTotal, setFoundTotal] = useState<number>(0);
  const [playableTotal, setPlayableTotal] = useState<number>(0);
  const [isSearching, setIsSearching] = useState(false);
  
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fix: Use ReturnType<typeof setInterval> instead of NodeJS.Timeout to avoid namespace errors in browser environment
  const monitorTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const sortedAgents = [...agents].sort((a, b) => a.name.localeCompare(b.name));

  const formatDuration = (ms: number) => {
    const totalSeconds = Math.floor(ms / 1000);
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  // Diagnostic Monitor Polling
  useEffect(() => {
    if (searchMode === 'monitor') {
      const poll = async () => {
        try {
          const results = await fetchMonitorRecordings();
          setMonitorResults(results);
          setPlayableTotal(results.length);
          setFoundTotal(results.length);
        } catch (e) { console.error('Monitor poll failed'); }
      };
      poll();
      monitorTimerRef.current = setInterval(poll, 10000);
    } else {
      if (monitorTimerRef.current) clearInterval(monitorTimerRef.current);
    }
    return () => { if (monitorTimerRef.current) clearInterval(monitorTimerRef.current); };
  }, [searchMode]);

  const handleSearch = async () => {
    if (searchMode === 'agent' && !selectedAgentName) return;
    if (searchMode === 'caller' && !callerNumber.trim()) return;

    setIsSearching(true);
    setSearchResults([]);
    setFoundTotal(0);
    setPlayableTotal(0);
    setError(null);
    setSelectedId(null);
    setAudioUrl(null);

    try {
      let resolvedUserId: string | undefined = undefined;
      if (searchMode === 'agent') {
        const foundAgent = agents.find(a => a.name === selectedAgentName);
        if (foundAgent) resolvedUserId = foundAgent.userId;
        else throw new Error("Target agent not found in active telemetry.");
      }

      const results = await searchInteractions(creds, actualRegion, {
        userId: resolvedUserId,
        ani: searchMode === 'caller' ? callerNumber.trim() : undefined,
        date: searchDate
      });
      
      setFoundTotal(results.totalFound);
      setPlayableTotal(results.playable.length);
      setSearchResults(results.playable);
      
      if (results.totalFound === 0) setError("No interactions found for this criteria in the selected period.");
      else if (results.playable.length === 0) setError("Interactions found, but recordings are still processing or metadata is pending.");
    } catch (err: any) { setError(err.message || "Search failed."); } 
    finally { setIsSearching(false); }
  };

  const handleSelectInteraction = async (id: string) => {
    setSelectedId(id);
    setAudioUrl(null);
    setLoadingAudio(true);
    setError(null);
    
    try {
      const url = await fetchRecordingMediaUrl(creds, id, actualRegion);
      if (url) setAudioUrl(`${url}?_t=${Date.now()}`);
      else { setError("Playback endpoint resolution failed."); setLoadingAudio(false); }
    } catch (err: any) { setError(err.message || "Failed to initialize playback."); setLoadingAudio(false); }
  };

  return (
    <div className="flex flex-col gap-6 h-full min-h-[500px]">
      <div className="bg-slate-50 dark:bg-slate-800/40 p-6 md:p-8 rounded-[2rem] border border-slate-100 dark:border-slate-800 shadow-sm space-y-6">
        <div className="flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
             <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-indigo-500/20">
                <i className="fa-solid fa-tower-observation"></i>
             </div>
             <div>
                <p className="text-[10px] font-black uppercase text-slate-500 tracking-widest leading-none">Intelligence Retrieval</p>
                <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase mt-1">Playable Surveillance Feed</h3>
             </div>
          </div>
          <div className="flex bg-white dark:bg-slate-900 p-1.5 rounded-2xl shadow-inner border border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar">
             {['agent', 'caller', 'monitor'].map((m) => (
               <button 
                 key={m}
                 onClick={() => { setSearchMode(m as any); setError(null); }}
                 className={`px-6 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap ${searchMode === m ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-500 dark:text-slate-400'}`}
               >
                 {m === 'monitor' ? 'Monitor Mode (Diag)' : `By ${m.charAt(0).toUpperCase() + m.slice(1)}`}
               </button>
             ))}
          </div>
        </div>

        {searchMode !== 'monitor' && (
          <div className="flex flex-col md:flex-row gap-4 items-end animate-in fade-in duration-300">
            <div className="flex-1 w-full space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-[9px] font-black uppercase text-slate-400 ml-2">Search Target</label>
                  {searchMode === 'agent' ? (
                    <select 
                      value={selectedAgentName}
                      onChange={(e) => setSelectedAgentName(e.target.value)}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500/20"
                    >
                      <option value="">-- Choose Agent --</option>
                      {sortedAgents.map(a => (
                        <option key={a.userId} value={a.name}>{a.name}</option>
                      ))}
                    </select>
                  ) : (
                    <input 
                      type="text"
                      placeholder="ANI (e.g. 7701234567)"
                      value={callerNumber}
                      onChange={(e) => setCallerNumber(e.target.value)}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                  )}
                </div>
                <div className="space-y-2">
                  <label className="text-[9px] font-black uppercase text-slate-400 ml-2">Shift Date (Baghdad Time)</label>
                  <input 
                    type="date"
                    value={searchDate}
                    onChange={(e) => setSearchDate(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>
            </div>
            <button 
              onClick={handleSearch}
              disabled={isSearching}
              className="w-full md:w-auto px-10 py-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-black rounded-2xl shadow-xl shadow-indigo-500/20 transition-all active:scale-95 uppercase text-[11px] tracking-widest flex items-center justify-center gap-2"
            >
              {isSearching ? <i className="fa-solid fa-spinner animate-spin"></i> : <i className="fa-solid fa-magnifying-glass-location"></i>}
              {isSearching ? 'Resolving Feed...' : 'Execute Search'}
            </button>
          </div>
        )}

        {searchMode === 'monitor' && (
          <div className="p-4 bg-indigo-500/10 border border-indigo-500/20 rounded-2xl animate-in fade-in slide-in-from-top-2">
            <p className="text-[10px] font-black uppercase text-indigo-600 dark:text-indigo-400 leading-relaxed">
              <i className="fa-solid fa-triangle-exclamation mr-2"></i>
              Monitor mode active. Scanning all interactions from last 48 hours for API-ready audio. Feed auto-refreshes every 10s.
            </p>
          </div>
        )}

        <div className="flex items-center justify-between">
           <p className="text-[8px] font-black uppercase text-slate-400"><i className="fa-solid fa-earth-asia mr-1 text-emerald-500"></i> Zone: Baghdad UTC+3 Sync • Playable Verified</p>
           {foundTotal > 0 && (
             <div className="flex gap-4">
                <p className="text-[10px] font-black text-slate-500 uppercase tracking-tighter">Total Found: <span className="text-indigo-600 dark:text-indigo-400">{foundTotal}</span></p>
                <p className="text-[10px] font-black text-emerald-600 uppercase tracking-tighter">Verified Playable: <span>{playableTotal}</span></p>
             </div>
           )}
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-6">
        <div className="flex-1 space-y-4">
          {searchMode !== 'monitor' && searchResults.length === 0 && !isSearching && !error && (
             <div className="py-20 text-center flex flex-col items-center gap-4 opacity-30 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-[2rem]">
                <i className="fa-solid fa-search text-4xl"></i>
                <p className="text-[10px] font-black uppercase tracking-widest">Awaiting search parameters</p>
             </div>
          )}

          {searchMode === 'monitor' && monitorResults.length === 0 && (
             <div className="py-20 text-center flex flex-col items-center gap-4 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-[2rem]">
                <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
                <p className="text-[10px] font-black uppercase tracking-widest text-indigo-600 animate-pulse">Searching for API-ready recordings...</p>
             </div>
          )}

          {error && (
             <div className="bg-red-50 dark:bg-red-900/10 p-6 rounded-2xl border border-red-100 dark:border-red-900/20 text-center space-y-3">
               <i className="fa-solid fa-circle-exclamation text-red-500 text-xl"></i>
               <p className="text-[10px] font-black uppercase text-red-600 leading-tight">{error}</p>
             </div>
          )}

          <div className="space-y-3 max-h-[600px] overflow-y-auto custom-scrollbar pr-2 pb-10">
            {searchMode === 'monitor' ? monitorResults.map((rec) => (
              <div key={rec.id} className="w-full bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-100 dark:border-slate-800 flex flex-col gap-4 animate-in fade-in duration-500">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-black text-slate-900 dark:text-white">{rec.subject}</p>
                    <p className="text-[9px] font-bold text-slate-500">ID: {rec.id.slice(0, 8)} • {new Date(rec.startTime).toLocaleString()}</p>
                  </div>
                  <span className="text-[8px] px-2 py-1 bg-emerald-500/10 text-emerald-600 rounded-full font-black uppercase tracking-widest">API-Ready</span>
                </div>
                <audio controls className="w-full h-10 outline-none" preload="none">
                  <source src={`/api/recordings/${rec.conversationId}`} type="audio/mpeg" />
                </audio>
              </div>
            )) : searchResults.map((call) => (
              <button
                key={call.id}
                onClick={() => handleSelectInteraction(call.id)}
                className={`w-full text-left p-4 rounded-2xl border transition-all flex items-center justify-between group ${
                  selectedId === call.id 
                  ? 'bg-indigo-600 border-indigo-500 shadow-lg shadow-indigo-500/20 text-white' 
                  : 'bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 hover:border-indigo-300'
                }`}
              >
                <div className="flex items-center gap-4">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${selectedId === call.id ? 'bg-white/20' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}>
                    <i className={`fa-solid ${call.direction === 'inbound' ? 'fa-arrow-down-long text-emerald-500' : 'fa-arrow-up-long text-blue-500'} text-xs`}></i>
                  </div>
                  <div>
                    <p className={`text-xs font-black tracking-tight ${selectedId === call.id ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                      {call.ani || 'External Number'} • {call.direction.toUpperCase()}
                    </p>
                    <p className={`text-[10px] font-bold ${selectedId === call.id ? 'text-white/70' : 'text-slate-500'}`}>
                      {call.startTime}
                    </p>
                  </div>
                </div>
                <div className="text-right flex items-center gap-4">
                  <div>
                     <p className={`text-xs font-black ${selectedId === call.id ? 'text-white' : 'text-slate-700 dark:text-slate-300'}`}>
                       {formatDuration(call.durationMs)}
                     </p>
                     <p className={`text-[8px] font-black uppercase ${selectedId === call.id ? 'text-emerald-300' : 'text-emerald-500'}`}>Playable Ready</p>
                  </div>
                  <i className={`fa-solid fa-play text-[10px] transition-transform group-hover:scale-125 ${selectedId === call.id ? 'text-white' : 'text-indigo-500'}`}></i>
                </div>
              </button>
            ))}
          </div>
        </div>

        {searchMode !== 'monitor' && (
          <div className="w-full lg:w-[400px]">
            <div className={`sticky top-0 bg-slate-50 dark:bg-slate-800/40 p-6 md:p-8 rounded-[2rem] border border-slate-200 dark:border-slate-800 transition-all ${selectedId ? 'opacity-100 translate-y-0' : 'opacity-50 pointer-events-none grayscale translate-y-4'}`}>
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-[10px] font-black uppercase text-slate-500 tracking-widest">Surveillance Terminal</h3>
                <div className="flex gap-1">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></div>
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500/40 animate-pulse delay-75"></div>
                </div>
              </div>
              
              {selectedId ? (
                <div className="space-y-6">
                  <div className="flex items-center gap-4 mb-4">
                    <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center text-white shadow-xl shadow-indigo-500/20">
                      <i className="fa-solid fa-compact-disc animate-spin-slow"></i>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[9px] font-black uppercase text-slate-400">Interaction ID</p>
                      <p className="text-[10px] font-black text-slate-900 dark:text-white truncate">{selectedId}</p>
                    </div>
                  </div>

                  {loadingAudio && (
                    <div className="py-10 text-center space-y-3">
                      <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
                      <p className="text-[9px] font-black uppercase text-indigo-600 animate-pulse">Establishing Raw Stream...</p>
                    </div>
                  )}

                  {audioUrl && !loadingAudio && (
                    <div className={`animate-in fade-in slide-in-from-bottom-2 duration-500`}>
                      <audio 
                        key={audioUrl} 
                        controls 
                        className="w-full outline-none h-10"
                        onLoadedMetadata={() => setLoadingAudio(false)}
                        autoPlay
                      >
                        <source src={audioUrl} type="audio/mpeg" />
                      </audio>
                      <div className="mt-4 p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800">
                        <p className="text-[8px] font-black uppercase text-slate-500 mb-2">surveillance metadata</p>
                        <div className="grid grid-cols-2 gap-2 text-[10px]">
                          <div className="p-2 bg-slate-50 dark:bg-slate-800 rounded-lg text-center border border-slate-100 dark:border-slate-800">
                            <p className="text-[7px] font-bold text-slate-400">STATUS</p>
                            <p className="font-black text-emerald-500 uppercase tracking-tighter">LIVE FEED</p>
                          </div>
                          <div className="p-2 bg-slate-50 dark:bg-slate-800 rounded-lg text-center border border-slate-100 dark:border-slate-800">
                            <p className="text-[7px] font-bold text-slate-400">CODEC</p>
                            <p className="font-black text-indigo-500 uppercase tracking-tighter">RAW BYTES</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-20 text-center flex flex-col items-center gap-4 opacity-40">
                  <i className="fa-solid fa-headset text-4xl"></i>
                  <p className="text-[10px] font-black uppercase tracking-[0.2em]">Select interaction to play</p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default RecordingsView;
