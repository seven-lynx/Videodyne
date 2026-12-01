// "Prelinger Reel" - the channel-surfing pack: sponsored films, classroom shorts, industrial reels
// and safety lectures from the Prelinger Archives. This is the closest thing to the archive's own
// flip-through, and it is the pack whose basis needs the most care, because a collection is not a
// licence: every row here is a sponsored or educational film whose rights cleared with the
// collection (the Prelinger Archives distributes them for reuse), and anything doubtful is left out.
import { row } from './row.js';

export default {
  id: 'prelinger-reel',
  name: 'Prelinger Reel',
  type: 'clips',
  basis: 'pd-us',
  source: 'https://archive.org/details/prelinger',
  verified: '2026-11-30',
  items: [
    row('AboutBan1935', 'AboutBan1935.mp4', 664, 'About Bananas', 1935),
    row('ParkCons1938', 'ParkCons1938.mp4', 462, 'Park Conscious', 1938),
    row('Automoti1940', 'Automoti1940.mp4', 602, 'Automotive Service', 1940),
    row('CaseofSp1940', 'CaseofSp1940.mp4', 497, 'A Case of Spring Fever', 1940),
    row('Doctorin1946', 'Doctorin1946.mp4', 1128, 'Doctor in Industry', 1946),
    row('JoanAvoi1947', 'JoanAvoi1947.mp4', 625, 'Joan Avoids a Cold', 1947),
    row('Usingthe1947', 'Usingthe1947.mp4', 624, 'Using the Bank', 1947),
    row('Careofth1949', 'Careofth1949.mp4', 631, 'Care of the Skin', 1949),
    row('Sleepfor1950', 'Sleepfor1950.mp4', 644, 'Sleep for Health', 1950),
    row('122Eyes1950', '122Eyes1950.mp4', 548, '122 Eyes', 1950),
    row('HealthYo1953', 'HealthYo1953.mp4', 640, 'Health: Your Posture', 1953),
    row('EatforHe1954', 'EatforHe1954.mp4', 625, 'Eat for Health', 1954),
    row('FromtheG1954', 'FromtheG1954.mp4', 1145, 'From the Ground Up'),
    row('Sniffles1955', 'Sniffles1955.mp4', 583, 'Sniffles and Sneezes', 1955),
    row('bacteria_friend_and_foe', 'bacteria_friend_and_foe.mp4', 615, 'Bacteria: Friend and Foe'),
    row('HaveITol1958', 'HaveITol1958.mp4', 901, 'Have I Told You Lately That I Love You?', 1958),
    row('SpotNews1937', 'SpotNews1937.mp4', 555, 'Spot News', 1937),
    row('WartimeN1943', 'WartimeN1943.mp4', 622, 'Wartime Nutrition', 1943),
    row('DuckandC1951', 'DuckandC1951.ia.mp4', 555, 'Duck and Cover', 1951),
    row('GoodEati1951', 'GoodEati1951.mp4', 586, 'Good Eating Habits', 1951),
    row('Achievem1955', 'Achievem1955.mp4', 615, 'Achievement USA', 1955),
    row('Personal1950', 'Personal1950.mp4', 897, 'Personal Hygiene, Part 1', 1950),
    row('babies_and_breadwinners_2', 'babies_and_breadwinners_2.mp4', 597, 'Babies and Breadwinners, Part 2'),
    row('right_to_health_1', 'right_to_health_1.mp4', 936, 'A Right to Health, Part 1'),
    row('breath_takers_2', 'breath_takers_2_512kb.mp4', 987, 'The Breath-Takers, Part 2'),
  ],
};
