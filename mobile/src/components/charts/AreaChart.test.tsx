/**
 * Régression « suivre la courbe » : au tactile, le graphe en aire affiche une
 * infobulle (libellé + valeur du point le plus proche) ancrée sur la courbe ;
 * elle suit le doigt pendant le glissement — miroir du survol web
 * (`handleMove`/`RechartsTooltip` du frontend). Avant ce portage, toucher la
 * courbe ne produisait aucun retour visible sur appareil.
 *
 * Les assertions portent sur les VALEURS (uniques : les libellés X du graphe
 * reprennent les mêmes dates que l'infobulle) ; `maxLabels={0}` réduit de
 * toute façon les repères X à un seul.
 */
import { fireEvent, render } from '@testing-library/react-native';

import { ThemeProvider } from '@/theme/ThemeProvider';

import { AreaChart } from './AreaChart';

const points = [
  { label: '20 nov.', value: 10 },
  { label: '21 nov.', value: 30 },
  { label: '22 nov.', value: 20 },
];

function renderChart(onSelect?: (index: number) => void) {
  // RTL 14 : `render` (et `fireEvent`) sont asynchrones.
  return render(
    <ThemeProvider>
      <AreaChart
        testID="chart"
        points={points}
        maxLabels={0}
        formatValue={(value) => `${value} min`}
        onSelect={onSelect}
      />
    </ThemeProvider>,
  );
}

/** Simule la mesure de largeur (onLayout ne se déclenche pas sous Jest).
 *  Trois points → x = 6, 150, 294 pour une largeur de 300. */
async function measure(chart: Parameters<typeof fireEvent>[0]) {
  await fireEvent(chart, 'layout', {
    nativeEvent: { layout: { width: 300, height: 160, x: 0, y: 0 } },
  });
}

describe('AreaChart (infobulle au toucher)', () => {
  it('naffiche aucune infobulle avant le premier toucher', async () => {
    const { queryByText } = await renderChart();
    expect(queryByText('20 min')).toBeNull();
  });

  it('au toucher, affiche la valeur du point le plus proche', async () => {
    const { getByTestId, getByText } = await renderChart();
    const chart = getByTestId('chart');
    await measure(chart);
    // 280 → le plus proche est le 3e point (x = 294) → 20 min.
    await fireEvent(chart, 'touchStart', { nativeEvent: { locationX: 280 } });
    expect(getByText('20 min')).toBeTruthy();
  });

  it('en glissant le doigt, linfobulle suit le point le plus proche', async () => {
    const { getByTestId, getByText, queryByText } = await renderChart();
    const chart = getByTestId('chart');
    await measure(chart);
    await fireEvent(chart, 'touchStart', { nativeEvent: { locationX: 280 } });
    expect(getByText('20 min')).toBeTruthy();
    // Glissement vers le début → 1er point (x = 6) → 10 min.
    await fireEvent(chart, 'touchMove', { nativeEvent: { locationX: 10 } });
    expect(getByText('10 min')).toBeTruthy();
    expect(queryByText('20 min')).toBeNull();
  });

  it('notifie onSelect à chaque changement de point', async () => {
    const onSelect = jest.fn();
    const { getByTestId } = await renderChart(onSelect);
    const chart = getByTestId('chart');
    await measure(chart);
    await fireEvent(chart, 'touchStart', { nativeEvent: { locationX: 150 } });
    expect(onSelect).toHaveBeenLastCalledWith(1);
    await fireEvent(chart, 'touchMove', { nativeEvent: { locationX: 294 } });
    expect(onSelect).toHaveBeenLastCalledWith(2);
  });
});