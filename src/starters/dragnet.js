// Dragnet (TV, 1951-1959). The 1950s series was never renewed, so the episodes are public domain in
// the United States; the radio run of the same name is in the Old-Time Radio pack's territory and is
// not repeated here.
//
// Rows play in manifest order, so the list below is the running order. Titles come from the items
// themselves, with the show's own "Dragnet:"/"Dragnet -" prefix trimmed: the channel already says it.
import { row } from './row.js';

export default {
  id: 'dragnet',
  name: 'Dragnet',
  type: 'tv',
  basis: 'pd-us',
  source: 'https://archive.org/details/classic_tv',
  verified: '2026-11-30',
  show: { title: 'Dragnet', year: 1951, plot: 'Sergeant Joe Friday works the Los Angeles Police Department case files, one clipped report at a time.', genres: ['crime', 'drama'] },
  items: [
    row('DragnetTheHumanBomb', 'Dragnet-theHumanBomb.mp4', 1559, 'The Human Bomb'),
    row('DragnetTheBigActor', 'Dragnet-bigActor.mp4', 1536, 'The Big Actor'),
    row('DragnetTheBigChildren', 'Dragnet-theBigChildren.ia.mp4', 1571, 'The Big Children'),
    row('DragnetTheBigLamp', 'Dragnet-theBigLamp.mp4', 1540, 'The Big Lamp'),
    row('DragnetTheBigWill', 'Dragnet-theBigWill.mp4', 1562, 'The Big Will'),
    row('DragnetTheBigWinchester', 'Dragnet-theBigWinchester.mp4', 1566, 'The Big Winchester'),
    row('DragnetTheBigLease', 'Dragnet-theBigLease.mp4', 1564, 'The Big Lease'),
    row('DragnetTheBigHate', 'Dragnet-theBigHate.mp4', 1564, 'The Big Hate'),
    row('DragnetTheBigMother', 'Dragnet-theBigMother.mp4', 1532, 'The Big Mother'),
    row('Dragnet_The_Big_Oskar', 'S08E04_The_Big_Oskar.mp4', 1552, 'The Big Oskar'),
    row('DragnetEpisode18TheBigSeventeenwcommercials', 'dragnet_bigseventeen.mp4', 1837, 'The Big Seventeen', 1952),
    row('DragnetTheBigWar', 'Dragnet-theBigWar.ia.mp4', 1554, 'The Big War'),
    row('DragnetTheBigFraud', 'Dragnet-theBigFraud.mp4', 1560, 'The Big Fraud'),
    row('Dragnet-TheBigTrunk1954', 'Dragnet_Big_Trunk_01_07_54.mp4', 1609, 'The Big Trunk', 1954),
    row('DragnetTheBigNewYear', 'Dragnet-theBigNewYear.mp4', 1543, 'The Big New Year'),
    row('DragnetTheBigHitRunKiller', 'DragnetTheBigHitRunKiller.mp4', 1584, 'The Big Hit-Run Killer', 1954),
    row('Dragnet-TheBigDeal1956', 'Dragnet_Big_deal_04_26_56.mp4', 1577, 'The Big Deal', 1956),
    row('DragnetTheBigDance', 'Dragnet-theBigDance.mp4', 1567, 'The Big Dance'),
    row('DragnetS01E05TheBigCast', 'Dragnet S01E05 The Big Cast - Watch Crime Series Online.mp4', 1476, 'The Big Cast', 1952),
    row('DragnetTheBigSeptemberManSeason1Episode11May81952', 'Dragnet_The_Big_September_Man_-_Season_1_Episode_11_-_May_8_1952.mp4', 1568, 'The Big September Man', 1952),
  ],
};
