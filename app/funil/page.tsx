'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  Users,
  Play,
  MousePointerClick,
  AlertTriangle,
  RefreshCw,
  Smartphone,
  Globe,
  ArrowDown,
  Layers,
  Download,
  Database,
  Search,
  Calendar,
  ShoppingBag,
  ShieldCheck,
  TrendingDown,
  MessageSquare,
} from 'lucide-react';

interface FunnelData {
  counts: {
    totalVisitors: number;
    rawSessionsCount: number;
    duplicatesRemoved: number;
    form_view: number;
    form_submit: number;
    vsl_start: number;
    vsl_30s: number;
    vsl_1m: number;
    vsl_2m: number;
    vsl_3m: number;
    vsl_5m: number;
    vsl_7m45s: number;
    vsl_cta_revealed: number;
    vsl_cta_clicked: number;
    resultado_view: number;
    scroll_25: number;
    scroll_50: number;
    scroll_75: number;
    scroll_100: number;
    btn_in_view: number;
    btn_clicked: number;
    checkout_view: number;
    checkout_success: number;
  };
  dropoffs: {
    parou_inicio: number;
    parou_pos_form: number;
    parou_vsl: number;
    parou_pos_vsl: number;
    parou_resultado: number;
    parou_oferta: number;
    parou_checkout: number;
    comprou: number;
  };
  bottleneck: string;
  countries: Array<{
    country: string;
    total: string;
    count: number;
    vslCompleted: number;
    sawBtn: number;
    clicked: number;
    purchased: number;
  }>;
  dailyBreakdown: Array<{
    date: string;
    label: string;
    visitors: number;
    whatsapp: number;
    vslStart: number;
    vsl7m45s: number;
    resultado: number;
    offerSeen: number;
    checkoutClicked: number;
    purchased: number;
    checkoutRatePct: number;
  }>;
  onlineCount?: number;
  onlineNow?: Array<{
    sessionId: string;
    device: string;
    country: string;
    city: string;
    currentStep: string;
    rawStep: string;
    vslWatched: string;
    maxScroll: string;
    secondsAgo: number;
  }>;
  recentSessions: Array<{
    sessionId: string;
    device: string;
    country: string;
    city: string;
    source: string;
    campaign: string;
    currentStep: string;
    stoppedCode: string;
    maxScroll: string;
    vslWatched: string;
    sawButton: boolean;
    clickedButton: boolean;
    purchased: boolean;
    secondsAgo: number;
    firstSeenFormatted?: string;
    lastSeenFormatted?: string;
    dateKey?: string;
  }>;
  filter: {
    range: string;
    from: string | null;
    to: string | null;
    todayKey: string;
    yesterdayKey: string;
  };
  persistedTotal?: number;
  cloudSyncStatus?: string;
  lastUpdated: string;
}

const COUNTRY_NAMES: Record<string, { name: string; flag: string }> = {
  MX: { name: 'México', flag: '🇲🇽' },
  CO: { name: 'Colômbia', flag: '🇨🇴' },
  ES: { name: 'Espanha', flag: '🇪🇸' },
  US: { name: 'Estados Unidos', flag: '🇺🇸' },
  BR: { name: 'Brasil', flag: '🇧🇷' },
  AR: { name: 'Argentina', flag: '🇦🇷' },
  CL: { name: 'Chile', flag: '🇨🇱' },
  PE: { name: 'Peru', flag: '🇵🇪' },
  EC: { name: 'Equador', flag: '🇪🇨' },
  GT: { name: 'Guatemala', flag: '🇬🇹' },
  DO: { name: 'Rep. Dominicana', flag: '🇩🇴' },
  BO: { name: 'Bolívia', flag: '🇧🇴' },
  CR: { name: 'Costa Rica', flag: '🇨🇷' },
  PA: { name: 'Panamá', flag: '🇵🇦' },
  UY: { name: 'Uruguai', flag: '🇺🇾' },
  PY: { name: 'Paraguai', flag: '🇵🇾' },
  VE: { name: 'Venezuela', flag: '🇻🇪' },
  PR: { name: 'Porto Rico', flag: '🇵🇷' },
  NI: { name: 'Nicarágua', flag: '🇳🇮' },
  HN: { name: 'Honduras', flag: '🇭🇳' },
  SV: { name: 'El Salvador', flag: '🇸🇻' },
};

function getCountry(code: string) {
  const c = (code || '').toUpperCase();
  return COUNTRY_NAMES[c] || { name: c || 'Outro', flag: '🌐' };
}

type DateRangeKey = 'today' | 'yesterday' | '7d' | '30d' | 'all' | 'custom';

export default function FunnelDashboard() {
  const [data, setData] = useState<FunnelData | null>(null);
  const [loading, setLoading] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [range, setRange] = useState<DateRangeKey>('today');
  const [customDate, setCustomDate] = useState<string>('');

  const buildQueryString = useCallback(
    (extraParams?: Record<string, string>) => {
      const params = new URLSearchParams();
      params.set('range', range);
      if (range === 'custom' && customDate) {
        params.set('date', customDate);
      }
      if (extraParams) {
        Object.entries(extraParams).forEach(([k, v]) => params.set(k, v));
      }
      return params.toString();
    },
    [range, customDate]
  );

  const fetchAnalytics = useCallback(
    async (forceFresh = true) => {
      try {
        const extra: Record<string, string> = { _t: String(Date.now()) };
        if (forceFresh) extra.refresh = '1';
        const qs = buildQueryString(extra);
        const res = await fetch(`/api/funnel-analytics?${qs}`, { cache: 'no-store' });
        const json = await res.json();
        if (json && json.counts) {
          setData(json);
        }
      } catch (e) {
        console.warn('Erro ao carregar analytics:', e);
      } finally {
        setLoading(false);
      }
    },
    [buildQueryString]
  );

  useEffect(() => {
    setLoading(true);
    fetchAnalytics(true);
    if (!autoRefresh) return;
    const interval = setInterval(() => fetchAnalytics(true), 4000);
    return () => clearInterval(interval);
  }, [fetchAnalytics, autoRefresh]);

  const c = data?.counts;
  const totalVisitors = c?.totalVisitors || 0;
  const baseVisitors = Math.max(totalVisitors, 1);

  const calcPct = (val: number | undefined) => {
    if (!val || totalVisitors === 0) return '0%';
    return `${Math.round((val / baseVisitors) * 100)}%`;
  };

  const filteredSessions = (data?.recentSessions || []).filter(s => {
    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    const cObj = getCountry(s.country);
    return (
      s.sessionId.toLowerCase().includes(term) ||
      s.country.toLowerCase().includes(term) ||
      cObj.name.toLowerCase().includes(term) ||
      (s.city || '').toLowerCase().includes(term) ||
      s.device.toLowerCase().includes(term) ||
      s.currentStep.toLowerCase().includes(term) ||
      (s.campaign || '').toLowerCase().includes(term)
    );
  });

  const handleSelectRange = (nextRange: DateRangeKey, dateVal = '') => {
    setRange(nextRange);
    setCustomDate(dateVal);
  };

  const d = data?.dropoffs;
  const dropoffItems = [
    {
      key: 'parou_inicio',
      label: 'Abriu o site e saiu (não digitou nº)',
      count: d?.parou_inicio || 0,
      color: 'border-slate-700 bg-slate-950 text-slate-200',
      badge: 'text-slate-400',
    },
    {
      key: 'parou_vsl',
      label: 'Saiu durante a VSL (antes dos 7m45s)',
      count: (d?.parou_vsl || 0) + (d?.parou_pos_form || 0),
      color: 'border-amber-700/40 bg-amber-950/20 text-amber-100',
      badge: 'text-amber-400',
    },
    {
      key: 'parou_pos_vsl',
      label: 'Viu VSL até 7m45s e não abriu /resultado',
      count: d?.parou_pos_vsl || 0,
      color: 'border-orange-700/40 bg-orange-950/20 text-orange-100',
      badge: 'text-orange-400',
    },
    {
      key: 'parou_resultado',
      label: 'Abriu /resultado e não rolou até o botão',
      count: d?.parou_resultado || 0,
      color: 'border-purple-700/40 bg-purple-950/20 text-purple-100',
      badge: 'text-purple-400',
    },
    {
      key: 'parou_oferta',
      label: 'Viu o botão de $27 USD e não clicou',
      count: d?.parou_oferta || 0,
      color: 'border-indigo-700/40 bg-indigo-950/20 text-indigo-100',
      badge: 'text-indigo-400',
    },
    {
      key: 'parou_checkout',
      label: 'Clicou para ir ao Checkout (não comprou)',
      count: d?.parou_checkout || 0,
      color: 'border-rose-700/40 bg-rose-950/20 text-rose-100',
      badge: 'text-rose-400',
    },
    {
      key: 'comprou',
      label: 'Compra Confirmada ✅',
      count: d?.comprou || 0,
      color: 'border-emerald-600/50 bg-emerald-950/30 text-emerald-100',
      badge: 'text-emerald-400',
    },
  ];

  const activeRangeLabel =
    range === 'today'
      ? `Hoje (${data?.filter?.todayKey?.split('-').reverse().join('/') || '...'})`
      : range === 'yesterday'
      ? `Ontem (${data?.filter?.yesterdayKey?.split('-').reverse().join('/') || '...'})`
      : range === '7d'
      ? 'Últimos 7 dias'
      : range === '30d'
      ? 'Últimos 30 dias'
      : range === 'custom' && customDate
      ? `Dia ${customDate.split('-').reverse().join('/')}`
      : 'Todo o Histórico';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 sm:p-6 lg:p-8 font-sans">
      <div className="max-w-6xl mx-auto space-y-6">

        {/* ── HEADER ── */}
        <header className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-5 border-b border-slate-800">
          <div>
            <div className="flex items-center gap-3">
              <div className="w-3 h-3 rounded-full bg-emerald-500 animate-pulse" />
              <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white flex items-center gap-2">
                <Layers className="w-6 h-6 text-emerald-400" />
                Painel de Funil & Conversão (IP Único)
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-slate-400 mt-1.5 flex items-center gap-2 flex-wrap">
              <span>Cada IP conta apenas 1 vez por período. Histórico completo e filtro por dia.</span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950/80 border border-emerald-600/40 text-emerald-300 text-xs font-semibold">
                <Database className="w-3 h-3" />
                {data?.persistedTotal || 0} sessões salvas na nuvem
              </span>
              {data?.lastUpdated && (
                <span className="text-[11px] text-slate-500 font-mono">
                  Atualizado: {data.lastUpdated}
                </span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => {
                window.open(`/api/funnel-analytics?${buildQueryString({ action: 'export_csv' })}`, '_blank');
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md transition"
              title="Baixar leads do período filtrado em Excel / CSV"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar CSV
            </button>

            <button
              onClick={() => setAutoRefresh(!autoRefresh)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                autoRefresh
                  ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              {autoRefresh ? '● Ao vivo (4s)' : 'Pausado'}
            </button>

            <button
              onClick={() => fetchAnalytics(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Atualizar
            </button>

            <button
              onClick={async () => {
                if (confirm('Tem certeza que deseja zerar TODO o histórico do funil?')) {
                  await fetch('/api/funnel-analytics?action=reset');
                  fetchAnalytics(true);
                }
              }}
              className="px-2.5 py-1.5 rounded-lg bg-rose-950/40 hover:bg-rose-900/60 border border-rose-800/60 text-xs font-medium text-rose-300 transition"
              title="Zerar todo o histórico"
            >
              Zerar
            </button>
          </div>
        </header>

        {/* ── BARRA DE FILTRO POR DIA ── */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mr-1">
              <Calendar className="w-4 h-4 text-emerald-400" />
              Período:
            </span>
            {(
              [
                { id: 'today', label: 'Hoje' },
                { id: 'yesterday', label: 'Ontem' },
                { id: '7d', label: '7 Dias' },
                { id: '30d', label: '30 Dias' },
                { id: 'all', label: 'Todo Histórico' },
              ] as Array<{ id: DateRangeKey; label: string }>
            ).map(btn => (
              <button
                key={btn.id}
                onClick={() => handleSelectRange(btn.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition border ${
                  range === btn.id
                    ? 'bg-emerald-600 border-emerald-500 text-white shadow'
                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                }`}
              >
                {btn.label}
              </button>
            ))}

            <div className="flex items-center gap-1.5 ml-1">
              <input
                type="date"
                value={customDate}
                onChange={e => {
                  if (e.target.value) {
                    handleSelectRange('custom', e.target.value);
                  } else {
                    handleSelectRange('all');
                  }
                }}
                className={`bg-slate-950 border rounded-lg px-2.5 py-1 text-xs font-semibold focus:outline-none ${
                  range === 'custom'
                    ? 'border-emerald-500 text-emerald-300'
                    : 'border-slate-800 text-slate-300'
                }`}
                title="Escolher um dia específico"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            <span>
              Mostrando: <strong className="text-white">{activeRangeLabel}</strong>
              {c && c.duplicatesRemoved > 0 && (
                <span className="ml-1.5 text-emerald-400/90">
                  ({c.duplicatesRemoved} IPs repetidos filtrados)
                </span>
              )}
            </span>
          </div>
        </div>

        {/* ── VISITANTES ONLINE AGORA (TEMPO REAL) ── */}
        <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl p-4 shadow-lg">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
              </span>
              <h2 className="text-sm sm:text-base font-bold text-white">
                Visitantes Online Agora (Últimos 5 min):{' '}
                <span className="text-emerald-400 font-black">{data?.onlineCount || 0}</span>
              </h2>
            </div>
            <span className="text-[11px] text-slate-400">
              Atualiza sozinho a cada 4 segundos (inclui IPs recorrentes ao vivo)
            </span>
          </div>

          {!data?.onlineNow || data.onlineNow.length === 0 ? (
            <div className="text-xs text-slate-500 bg-slate-950/70 border border-slate-800 rounded-xl px-3.5 py-2.5">
              Nenhum visitante ativo nos últimos 5 minutos neste momento.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {data.onlineNow.map((v, idx) => {
                const cObj = getCountry(v.country);
                return (
                  <div
                    key={idx}
                    className="bg-slate-950 border border-emerald-900/50 rounded-xl p-3 flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 font-bold text-white">
                        <span>{cObj.flag}</span>
                        <span>{cObj.name}{v.city ? ` (${v.city})` : ''}</span>
                      </span>
                      <span className="text-[11px] font-mono text-emerald-400">
                        {v.secondsAgo < 60 ? `há ${v.secondsAgo}s` : `há ${Math.floor(v.secondsAgo / 60)}m`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="truncate max-w-[190px] text-slate-200 font-medium">{v.currentStep}</span>
                      <span className="font-mono text-amber-300">VSL {v.vslWatched} · {v.maxScroll}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ── ALERTA DE DIAGNÓSTICO ── */}
        {data?.bottleneck && (
          <div
            className={`p-4 rounded-xl border flex items-start gap-3.5 shadow-lg ${
              data.bottleneck.startsWith('🚨')
                ? 'bg-rose-950/40 border-rose-600/40 text-rose-200'
                : 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200'
            }`}
          >
            <AlertTriangle
              className={`w-5 h-5 flex-shrink-0 mt-0.5 ${
                data.bottleneck.startsWith('🚨') ? 'text-rose-400' : 'text-emerald-400'
              }`}
            />
            <div>
              <h3 className="font-bold text-xs tracking-wider uppercase text-white">
                Diagnóstico Automático ({activeRangeLabel}):
              </h3>
              <p className="text-sm font-medium mt-0.5 leading-relaxed">{data.bottleneck}</p>
            </div>
          </div>
        )}

        {/* ── 4 KPI HIGHLIGHTS ── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-blue-400" /> Visitas Únicas
            </span>
            <div className="text-2xl sm:text-3xl font-black text-white mt-1">
              {totalVisitors}
            </div>
            <span className="text-xs text-blue-400/90 font-medium">100% (1 IP = 1 pessoa)</span>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-cyan-400" /> Digitaram Número
            </span>
            <div className="text-2xl sm:text-3xl font-black text-white mt-1">
              {c?.form_submit || 0}
            </div>
            <span className="text-xs text-cyan-400/90 font-medium">
              {calcPct(c?.form_submit)} das visitas
            </span>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <MousePointerClick className="w-3.5 h-3.5 text-emerald-400" /> Foram p/ Checkout
            </span>
            <div className="text-2xl sm:text-3xl font-black text-emerald-400 mt-1">
              {c?.btn_clicked || 0}
            </div>
            <span className="text-xs text-emerald-400/90 font-medium">
              {calcPct(c?.btn_clicked)} das visitas
            </span>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <ShoppingBag className="w-3.5 h-3.5 text-amber-400" /> Compraram
            </span>
            <div className="text-2xl sm:text-3xl font-black text-amber-300 mt-1">
              {c?.checkout_success || 0}
            </div>
            <span className="text-xs text-slate-400 font-medium">
              {c?.btn_clicked
                ? `${Math.round(((c?.checkout_success || 0) / c.btn_clicked) * 100)}% dos que foram p/ checkout`
                : '0% das visitas'}
            </span>
          </div>
        </div>

        {/* ── FUNIL DECRESCENTE PRINCIPAL ── */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                <Layers className="w-5 h-5 text-emerald-400" />
                Funil Completo (Da Visita até a Compra)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Acompanhe quantas pessoas avançaram para cada etapa (sempre em ordem decrescente de 100% até 0%)
              </p>
            </div>
            <span className="text-xs font-mono text-slate-400 bg-slate-950 px-3 py-1 rounded-lg border border-slate-800">
              Base: {totalVisitors} IPs únicos
            </span>
          </div>

          <div className="space-y-4">
            <FunnelBarItem
              stepNumber={1}
              label="Visitaram o Site (Página Inicial)"
              count={c?.form_view || 0}
              prevCount={c?.form_view || 0}
              total={baseVisitors}
              colorClass="bg-blue-500"
              isFirst
            />

            <FunnelBarItem
              stepNumber={2}
              label="Digitaram o WhatsApp (Enviaram o Número)"
              count={c?.form_submit || 0}
              prevCount={c?.form_view || 0}
              total={baseVisitors}
              colorClass="bg-cyan-500"
            />

            <FunnelBarItem
              stepNumber={3}
              label="Iniciaram a VSL (Vídeo de Análise)"
              count={c?.vsl_start || 0}
              prevCount={c?.form_submit || 0}
              total={baseVisitors}
              colorClass="bg-amber-500"
            />

            <FunnelBarItem
              stepNumber={4}
              label="Assistiram a VSL até Liberar o Botão (7m45s)"
              count={c?.vsl_7m45s || 0}
              prevCount={c?.vsl_start || 0}
              total={baseVisitors}
              colorClass="bg-orange-500"
            />

            <FunnelBarItem
              stepNumber={5}
              label="Entraram na Página de Resultados (/resultado)"
              count={c?.resultado_view || 0}
              prevCount={c?.vsl_7m45s || 0}
              total={baseVisitors}
              colorClass="bg-purple-500"
            />

            <FunnelBarItem
              stepNumber={6}
              label="Rolaram a Página e Viram o Botão de $27"
              count={c?.btn_in_view || 0}
              prevCount={c?.resultado_view || 0}
              total={baseVisitors}
              colorClass="bg-indigo-500"
            />

            <FunnelBarItem
              stepNumber={7}
              label="Clicaram no Botão e Foram para o Checkout"
              count={c?.btn_clicked || 0}
              prevCount={c?.btn_in_view || 0}
              total={baseVisitors}
              colorClass="bg-emerald-500"
            />

            <FunnelBarItem
              stepNumber={8}
              label="Compraram (Pedido Confirmado)"
              count={c?.checkout_success || 0}
              prevCount={c?.btn_clicked || 0}
              total={baseVisitors}
              colorClass="bg-emerald-300"
            />
          </div>
        </div>

        {/* ── ONDE AS PESSOAS PARARAM (SOMA = 100%) ── */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl">
          <div className="mb-4">
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <TrendingDown className="w-5 h-5 text-rose-400" />
              Onde Cada Pessoa Parou no Funil (Soma = {totalVisitors} visitantes)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Mostra exatamente em qual etapa cada lead parou pela última vez
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {dropoffItems.map(item => (
              <div key={item.key} className={`p-3.5 rounded-xl border ${item.color}`}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-black text-white">{item.count}</span>
                  <span className={`text-xs font-bold ${item.badge}`}>{calcPct(item.count)}</span>
                </div>
                <div className="text-xs font-medium mt-1 leading-snug opacity-90">
                  {item.label}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── HISTÓRICO DIÁRIO (CLIQUE PARA FILTRAR O DIA) ── */}
        {data?.dailyBreakdown && data.dailyBreakdown.length > 0 && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <Calendar className="w-5 h-5 text-emerald-400" />
                  Histórico Dia a Dia (Clique em um dia para filtrar)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Todos os dias recuperados e salvos com IPs únicos por dia
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950 text-slate-400 uppercase tracking-wider font-semibold border-b border-slate-800">
                  <tr>
                    <th className="py-2.5 px-3">Dia</th>
                    <th className="py-2.5 px-3 text-center">Visitas</th>
                    <th className="py-2.5 px-3 text-center">Digitou Nº</th>
                    <th className="py-2.5 px-3 text-center">Viu VSL 7m45s</th>
                    <th className="py-2.5 px-3 text-center">/resultado</th>
                    <th className="py-2.5 px-3 text-center">Viu Botão</th>
                    <th className="py-2.5 px-3 text-center">Clicou Checkout</th>
                    <th className="py-2.5 px-3 text-center">Taxa Visita→Checkout</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-medium">
                  {data.dailyBreakdown.map(day => {
                    const isSelected =
                      (range === 'today' && day.date === data.filter.todayKey) ||
                      (range === 'yesterday' && day.date === data.filter.yesterdayKey) ||
                      (range === 'custom' && customDate === day.date);

                    return (
                      <tr
                        key={day.date}
                        onClick={() => handleSelectRange('custom', day.date)}
                        className={`cursor-pointer transition ${
                          isSelected
                            ? 'bg-emerald-950/40 text-white'
                            : 'hover:bg-slate-800/40 text-slate-300'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-bold">
                          <span className="inline-flex items-center gap-1.5">
                            {day.label}
                            <span className="text-[10px] font-mono text-slate-500">({day.date})</span>
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-black text-white">{day.visitors}</td>
                        <td className="py-2.5 px-3 text-center">{day.whatsapp}</td>
                        <td className="py-2.5 px-3 text-center text-amber-300">{day.vsl7m45s}</td>
                        <td className="py-2.5 px-3 text-center text-purple-300">{day.resultado}</td>
                        <td className="py-2.5 px-3 text-center text-indigo-300">{day.offerSeen}</td>
                        <td className="py-2.5 px-3 text-center font-black text-emerald-400">
                          {day.checkoutClicked}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/40 text-emerald-300 font-bold">
                            {day.checkoutRatePct}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── RETENÇÃO DA VSL & SCROLL DEPTH ── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl">
            <div className="mb-4">
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                <Play className="w-5 h-5 text-amber-400" />
                Retenção na VSL (De quem iniciou o vídeo)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Quantos seguram o vídeo até o botão aparecer em 7m45s
              </p>
            </div>

            <div className="space-y-3">
              <VslRetentionRow label="Iniciaram a VSL" count={c?.vsl_start || 0} total={c?.vsl_start || 1} />
              <VslRetentionRow label="Passaram de 30 segundos" count={c?.vsl_30s || 0} total={c?.vsl_start || 1} />
              <VslRetentionRow label="Chegaram a 1 minuto" count={c?.vsl_1m || 0} total={c?.vsl_start || 1} />
              <VslRetentionRow label="Chegaram a 3 minutos" count={c?.vsl_3m || 0} total={c?.vsl_start || 1} />
              <VslRetentionRow label="Chegaram a 5 minutos" count={c?.vsl_5m || 0} total={c?.vsl_start || 1} />
              <VslRetentionRow
                label="7m45s (Botão Liberado)"
                count={c?.vsl_7m45s || 0}
                total={c?.vsl_start || 1}
                highlight
              />
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl">
            <div className="mb-4">
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                <ArrowDown className="w-5 h-5 text-indigo-400" />
                Rolagem (Scroll) na Página /resultado
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Base: {c?.resultado_view || 0} leads que abriram /resultado
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              <div className="bg-slate-950 p-4 rounded-xl border border-slate-800">
                <span className="text-xs text-slate-400 font-semibold">Rolaram 25%:</span>
                <div className="text-xl sm:text-2xl font-black text-white mt-1">{c?.scroll_25 || 0}</div>
                <span className="text-xs text-slate-400">
                  {c?.resultado_view ? Math.round(((c?.scroll_25 || 0) / c.resultado_view) * 100) : 0}% dos que abriram
                </span>
              </div>

              <div className="bg-slate-950 p-4 rounded-xl border border-slate-800">
                <span className="text-xs text-slate-400 font-semibold">Rolaram 50%:</span>
                <div className="text-xl sm:text-2xl font-black text-white mt-1">{c?.scroll_50 || 0}</div>
                <span className="text-xs text-slate-400">
                  {c?.resultado_view ? Math.round(((c?.scroll_50 || 0) / c.resultado_view) * 100) : 0}% dos que abriram
                </span>
              </div>

              <div className="bg-slate-950 p-4 rounded-xl border border-slate-800">
                <span className="text-xs text-slate-400 font-semibold">Rolaram 75%:</span>
                <div className="text-xl sm:text-2xl font-black text-white mt-1">{c?.scroll_75 || 0}</div>
                <span className="text-xs text-slate-400">
                  {c?.resultado_view ? Math.round(((c?.scroll_75 || 0) / c.resultado_view) * 100) : 0}% dos que abriram
                </span>
              </div>

              <div className="p-4 rounded-xl border border-emerald-900/50 bg-emerald-950/20">
                <span className="text-xs text-emerald-400 font-semibold">Viram Botão ($27):</span>
                <div className="text-xl sm:text-2xl font-black text-emerald-300 mt-1">{c?.btn_in_view || 0}</div>
                <span className="text-xs text-emerald-400/80 font-medium">
                  {c?.resultado_view ? Math.round(((c?.btn_in_view || 0) / c.resultado_view) * 100) : 0}% viram a oferta
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ── PAÍSES ── */}
        {data?.countries && data.countries.length > 0 && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl">
            <h2 className="text-base font-bold text-white flex items-center gap-2 mb-3">
              <Globe className="w-4 h-4 text-emerald-400" />
              Origem dos Leads por País ({activeRangeLabel})
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {data.countries.map((item, idx) => {
                const cObj = getCountry(item.country);
                return (
                  <div
                    key={idx}
                    className={`p-3 rounded-xl border ${
                      item.country === 'VE'
                        ? 'bg-rose-950/20 border-rose-800/40'
                        : 'bg-slate-950 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-xl">{cObj.flag}</span>
                      <span className="font-semibold text-xs text-slate-200 truncate">{cObj.name}</span>
                    </div>
                    <div className="mt-2 flex items-baseline justify-between">
                      <span className="text-lg font-black text-white">{item.count} leads</span>
                      <span className="text-[11px] text-emerald-400 font-semibold">
                        {item.clicked} checkout
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      {item.vslCompleted} viram VSL · {item.sawBtn} oferta
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── REGISTRO INDIVIDUAL DE CADA LEAD ── */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl overflow-hidden">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-emerald-400" />
                Visitantes Únicos ({filteredSessions.length} registros em {activeRangeLabel})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Cada linha representa 1 IP único, mostrando exatamente onde parou
              </p>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Filtrar país, cidade, etapa..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase tracking-wider font-semibold border-b border-slate-800">
                <tr>
                  <th className="py-2.5 px-3">Data / Hora</th>
                  <th className="py-2.5 px-3">Dispositivo</th>
                  <th className="py-2.5 px-3">País & Cidade</th>
                  <th className="py-2.5 px-3">Onde Parou</th>
                  <th className="py-2.5 px-3 text-center">VSL</th>
                  <th className="py-2.5 px-3 text-center">Scroll</th>
                  <th className="py-2.5 px-3 text-center">Viu Oferta?</th>
                  <th className="py-2.5 px-3 text-center">Status Final</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-medium">
                {filteredSessions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      Nenhum visitante único encontrado neste período.
                    </td>
                  </tr>
                ) : (
                  filteredSessions.map((s, idx) => {
                    const cObj = getCountry(s.country);
                    return (
                      <tr key={idx} className="hover:bg-slate-800/40 transition">
                        <td className="py-2.5 px-3 text-slate-400 font-mono text-[11px] whitespace-nowrap">
                          <div>{s.lastSeenFormatted || s.firstSeenFormatted || 'Agora'}</div>
                          {s.secondsAgo <= 300 && (
                            <div className="text-[10px] text-emerald-400 font-semibold">
                              ● ativo há {s.secondsAgo < 60 ? `${s.secondsAgo}s` : `${Math.floor(s.secondsAgo / 60)}m`}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-300">
                          <span className="inline-flex items-center gap-1.5">
                            <Smartphone className="w-3.5 h-3.5 text-slate-400" />
                            {s.device}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-300">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="text-base">{cObj.flag}</span>
                            <span>
                              {cObj.name} {s.city ? `(${s.city})` : ''}
                            </span>
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-200">
                          <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px]">
                            {s.currentStep}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono text-amber-300">
                          {s.vslWatched}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono text-slate-300">
                          {s.maxScroll}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {s.sawButton ? (
                            <span className="text-emerald-400 font-bold">Sim</span>
                          ) : (
                            <span className="text-slate-600">Não</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {s.purchased ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/50 text-[11px] font-bold">
                              COMPROU ✅
                            </span>
                          ) : s.clickedButton ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-600/40 text-[11px] font-bold">
                              CHECKOUT
                            </span>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

function FunnelBarItem({
  stepNumber,
  label,
  count,
  prevCount,
  total,
  colorClass,
  isFirst = false,
}: {
  stepNumber: number;
  label: string;
  count: number;
  prevCount: number;
  total: number;
  colorClass: string;
  isFirst?: boolean;
}) {
  const totalPct = Math.max(0, Math.min(100, Math.round((count / (total || 1)) * 100)));
  const stepPct = isFirst
    ? 100
    : prevCount > 0
    ? Math.max(0, Math.min(100, Math.round((count / prevCount) * 100)))
    : 0;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs sm:text-sm">
        <div className="flex items-center gap-2">
          <span className="w-5 h-5 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center font-bold text-xs flex-shrink-0">
            {stepNumber}
          </span>
          <span className="font-semibold text-white">{label}</span>
        </div>
        <div className="flex items-center gap-3 pl-7 sm:pl-0">
          {!isFirst && (
            <span className="text-[11px] text-slate-400">
              {stepPct}% da etapa anterior
            </span>
          )}
          <span className="font-black text-white text-sm sm:text-base">{count}</span>
          <span className="text-xs font-bold text-emerald-400 w-11 text-right">
            {totalPct}%
          </span>
        </div>
      </div>

      <div className="w-full bg-slate-950 rounded-full h-3 overflow-hidden border border-slate-800">
        <div
          className={`h-full rounded-full transition-all duration-500 ${colorClass}`}
          style={{ width: `${Math.max(totalPct, count > 0 ? 2 : 0)}%` }}
        />
      </div>
    </div>
  );
}

function VslRetentionRow({
  label,
  count,
  total,
  highlight = false,
}: {
  label: string;
  count: number;
  total: number;
  highlight?: boolean;
}) {
  const pct = Math.max(0, Math.min(100, Math.round((count / (total || 1)) * 100)));

  return (
    <div
      className={`p-2.5 rounded-lg border flex items-center justify-between text-xs ${
        highlight ? 'bg-emerald-950/20 border-emerald-800/40' : 'bg-slate-950 border-slate-800'
      }`}
    >
      <span className={highlight ? 'text-emerald-300 font-bold' : 'text-slate-300'}>{label}</span>
      <div className="flex items-center gap-2 font-mono">
        <span className="text-white font-bold">{count}</span>
        <span className="text-slate-500 text-[11px]">({pct}%)</span>
      </div>
    </div>
  );
}
