import { useMemo } from 'react';
import { PLATFORM_BY_ID } from '../data/catalog';
import { activePlatforms } from '../domain/aggregate';
import { fmtInt, ND } from '../domain/format';
import { useStore } from '../state/store';
import { DataTable, Empty, ExportButtons, Note, Panel, PlatformBadge, Section, type Col } from '../components/ui/ui';
import type { FollowerDay } from '../types';
import type { Table } from '../utils/export';

const fmtDate = (iso: string) => iso.split('-').reverse().join('/');
const fmtGain = (g: number | null) => (g === null ? ND : `${g > 0 ? '+' : ''}${fmtInt(g)}`);

/**
 * Registro diário de seguidores (coleta própria; a planilha não traz esses dados).
 * Respeita só o filtro de redes: seguidores são dados da conta, não de publicação.
 */
export function FollowersDaily() {
  const { ds, state } = useStore();
  const nets = useMemo(() => new Set(activePlatforms(state.sel)), [state.sel]);
  const rows = useMemo(() => ds.followersDaily.filter((r) => nets.has(r.platform)), [ds.followersDaily, nets]);
  const first = useMemo(() => ds.followersDaily.reduce<string | null>((m, r) => (m === null || r.date < m ? r.date : m), null), [ds.followersDaily]);
  const last = useMemo(() => ds.followersDaily.reduce<string | null>((m, r) => (m === null || r.date > m ? r.date : m), null), [ds.followersDaily]);

  const cols: Col<FollowerDay>[] = [
    { id: 'd', label: 'Data', render: (r) => fmtDate(r.date), sort: (r) => r.date },
    { id: 'r', label: 'Rede', render: (r) => <PlatformBadge id={r.platform} />, sort: (r) => PLATFORM_BY_ID[r.platform].name },
    { id: 's', label: 'Seguidores', num: true, render: (r) => fmtInt(r.followers), sort: (r) => r.followers },
    { id: 'g', label: 'Saldo vs. dia anterior', num: true, render: (r) => (r.gain === null ? <span className="nd" title="Sem registro no dia anterior">{ND}</span> : fmtGain(r.gain)), sort: (r) => r.gain },
  ];
  const exportT = (): Table => ({
    name: 'seguidores-diarios', headers: ['Data', 'Rede', 'Seguidores', 'Saldo vs. dia anterior'],
    rows: [...rows].sort((a, b) => b.date.localeCompare(a.date) || a.platform.localeCompare(b.platform)).map((r) => [r.date, PLATFORM_BY_ID[r.platform].name, r.followers, r.gain]),
  });

  return (
    <Section title="Seguidores diários" sub="Registro próprio, uma coleta por dia. Seguidores somados entre redes são vínculos de seguimento, não pessoas únicas.">
      {!ds.followersDaily.length ? <Empty>O registro diário de seguidores ainda não foi publicado.</Empty> : (
        <>
          <Note>Registro iniciado em <b>{fmtDate(first!)}</b> (último dia: {fmtDate(last!)}); não há histórico anterior. O saldo só aparece entre dois dias consecutivos, e n/d indica dia sem registro, não zero. O YouTube informa o número arredondado (de 10 em 10 mil), então seu saldo diário não é confiável.</Note>
          <Panel title="Seguidores por rede e dia" tools={<ExportButtons table={exportT} />} light>
            {rows.length ? <DataTable rows={rows} cols={cols} rowKey={(r) => `${r.platform}|${r.date}`} defaultSort="d" pageSize={15} /> : <Empty>Nenhuma das redes selecionadas tem registro de seguidores.</Empty>}
          </Panel>
        </>
      )}
    </Section>
  );
}
