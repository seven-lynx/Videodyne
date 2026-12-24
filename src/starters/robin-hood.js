// The Adventures of Robin Hood (TV, 1955). The ITV series, from the public-domain transfers the
// archive holds under `classic_tv`. Rows play in manifest order.
import { row } from './row.js';

export default {
  id: 'robin-hood',
  name: 'The Adventures of Robin Hood',
  type: 'tv',
  basis: 'pd-us',
  source: 'https://archive.org/details/classic_tv',
  verified: '2026-12-23',
  optIn: true,
  show: { title: 'The Adventures of Robin Hood', year: 1955, plot: 'Robin of Loxley and his Merry Men hold Sherwood Forest against the Sheriff of Nottingham.', genres: ['adventure', 'drama'] },
  items: [
    row('Robin_Hood_04_Friar_Tuck', 'Robin_Hood_04_Friar_Tuck.mp4', 1504, 'Friar Tuck', 1955),
    row('Robin_Hood_12_The_Highlander', 'Robin_Hood_12_The_Highlander.mp4', 1564, 'The Highlander', 1955),
    row('Robin_Hood_03_Dead_Or_Alive', 'Robin_Hood_03_Dead_Or_Alive.mp4', 1560, 'Dead or Alive', 1955),
    row('Robin_Hood_14_The_Betrothal', 'Robin_Hood_14_The_Betrothal.mp4', 1479, 'The Betrothal', 1955),
    row('AdventuresOfRobinHoodEp1TheComingOfRobinHood', 'Adventures of Robin Hood ( ep 1 the Coming of Robin Hood).mp4', 1585, 'The Coming of Robin Hood', 1955),
    row('AdventuresOfRobinHoodep2TheMoneylender', 'Adventures of Robin Hood (ep 2 the Moneylender).mp4', 1553, 'The Moneylender', 1955),
    row('AdventuresOfRobinHoodep5MaidMarion', 'Adventures of Robin Hood (ep 5 Maid Marion).mp4', 1567, 'Maid Marian', 1955),
    row('AdventuresOfRobinHoodEp6GuestForTheGallows', 'Adventures of Robin Hood ep 6 Guest for the Gallows.mp4', 1566, 'Guest for the Gallows', 1955),
    row('AdventuresOfRobinHoodEp7TheChallenge', 'Adventures of Robin Hood ep 7 the Challenge.mp4', 1522, 'The Challenge', 1955),
    row('AdventuresOfRobinHoodEp8QueenEleanor', 'Adventures of Robin Hood ep 8 Queen Eleanor.mp4', 1573, 'Queen Eleanor', 1955),
    row('AdventuresOfRobinHoodep9Checkmate', 'Adventures of Robin Hood (ep 9 Checkmate).mp4', 1519, 'Checkmate', 1955),
    row('AdventuresOfRobinHoodep10TheOrdeal', 'Adventures of Robin Hood (ep 10 The Ordeal).mp4', 1487, 'The Ordeal', 1955),
    row('AdventuresOfRobinHoodEp11AHusbandForMarion', 'Adventures of Robin Hood - ep 11 A Husband for Marion.mp4', 1487, 'A Husband for Marion', 1955),
    row('AdventuresOfRobinHood9ep13TheYoungestOutlaw', 'Adventures of Robin Hood 9ep 13 the Youngest Outlaw).mp4', 1535, 'The Youngest Outlaw', 1955),
    row('AdventuresOfRobinHoodeip15TheAlchemist', 'Adventures of Robin Hood (eip 15 the Alchemist).mp4', 1489, 'The Alchemist', 1955),
    row('AdventuresOfRobinHoodep16TheJongleur', 'Adventures of Robin Hood (ep 16 The Jongleur ).mp4', 1572, 'The Jongleur', 1955),
    row('AdventuresOfRobinHoodEP17TheBrothers', 'Adventures of Robin Hood (EP 17 the Brothers).mp4', 1495, 'The Brothers', 1955),
    row('AdventuresOfRobinHoodep18TheIntruders', 'Adventures of Robin Hood (ep 18 The Intruders).mp4', 1487, 'The Intruders', 1955),
    row('AdventuresOfRobinHoodep19TheSheriffsBoots', 'Adventures of Robin Hood (ep 19 The Sheriff\'s Boots).mp4', 1533, 'The Sheriff\'s Boots', 1955),
    row('AdventuresOfRobinHoodep20ErrandOfMercy', 'Adventures of Robin Hood (ep 20 Errand of Mercy).mp4', 1517, 'Errand of Mercy', 1955),
  ],
};
