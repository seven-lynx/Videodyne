// "Open Movies" - the Blender Foundation's open movies, the cleanest licence in the catalog: every
// one is Creative Commons Attribution, which allows redistribution and broadcast with credit. The
// credit lives in each row's plot, because a CC BY work without attribution is not licensed at all.
import { row } from './row.js';

const credit = (text) => `${text} (Blender Foundation, CC BY)`;

export default {
  id: 'open-movies',
  name: 'Open Movies',
  type: 'clips',
  basis: 'cc-by',
  source: 'https://studio.blender.org/films/',
  verified: '2026-11-30',
  items: [
    row('BigBuckBunny_124', 'Content/big_buck_bunny_720p_surround.mp4', 597, 'Big Buck Bunny', 2008, { plot: credit('A rabbit settles a score with three rodents.') }),
    row('Sintel', 'sintel-2048-stereo_512kb.mp4', 888, 'Sintel', 2010, { plot: credit('A dragon hunter searches for the creature she once nursed back to health.') }),
    row('Tears-of-Steel', 'tears_of_steel_1080p.mp4', 734, 'Tears of Steel', 2012, { plot: credit('Amsterdam, forty years on: a rescue in a city of robots.') }),
    row('Caminandes1LlamaDrama', '01_llama_drama_1080p.mp4', 90, 'Caminandes: Llama Drama', 2013, { plot: credit('A llama meets a fence.') }),
    row('Caminandes2GranDillama', '02_gran_dillama_1080p.mp4', 146, 'Caminandes: Gran Dillama', 2013, { plot: credit('A llama meets a road.') }),
    row('CosmosLaundromatFirstCycle', 'Cosmos Laundromat - First Cycle (1080p).mp4', 731, 'Cosmos Laundromat: First Cycle', 2015, { plot: credit('A suicidal sheep is offered a life worth living.') }),
    row('CaminandesLlamigos', 'Caminandes_ Llamigos-1080p.mp4', 150, 'Caminandes: Llamigos', 2016, { plot: credit('A llama meets a penguin and a berry.') }),
    row('agent327operationbarbershop', 'agent327-1080.ia.mp4', 232, 'Agent 327: Operation Barbershop', 2017, { plot: credit('A Dutch secret agent gets a haircut.') }),
    row('ElephantsDream_628', 'ElephantsDream_720p_DivXPlus_512kb.mp4', 658, 'Elephants Dream', 2006, { plot: credit('Two men explore a strange mechanical world.') }),
    row('spring_blenderopenmovie', 'Spring - Blender Open Movie - YouTube.mp4', 464, 'Spring', 2019, { plot: credit('A shepherd girl and her dog face the spirits of the mountains.') }),
    row('Glass_201703', 'Glass.mp4', 193, 'Glass Half', 2015, { plot: credit('A glass half full meets a glass half empty.') }),
  ],
};
