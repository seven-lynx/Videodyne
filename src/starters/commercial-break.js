// "Commercial Break" - television spots from 1950-1963, the period whose advertising is most often
// in the public domain through non-renewal. Adverts are a weak claim at the best of times, so the
// pack sets `pdMark`: every row's own item must carry a public-domain mark or CC0, and the validator
// refuses a spot without one. Rows are all over a minute, so the channel never airs a two-second
// fragment, and the pack still runs for over three quarters of an hour.
import { row } from './row.js';

export default {
  id: 'commercial-break',
  name: 'Commercial Break',
  type: 'clips',
  basis: 'pd-us',
  pdMark: true,
  source: 'https://archive.org/details/classic_tv_commercials',
  verified: '2026-11-30',
  items: [
    row('Univac_Commercial_Classic_Old_Vintage', 'UnivacCommercial.mp4', 176, 'A UNIVAC Computer', 1956),
    row('1958ILoveLucyFordCommercials', '1958 I Love Lucy Ford Commercials.mp4', 205, 'I Love Lucy Ford Commercials', 1958),
    row('Zarbon_Eats_Little_Children', 'Coca-Cola_5_512kb.mp4', 110, 'Coca-Cola, No. 5', 1955),
    row('Better_Than_The_Betty_Hutton_Show', 'Sugar_Smacks_Cereal_512kb.mp4', 138, "Kellogg's Sugar Smacks", 1954),
    row('GE_Dish_Washer', 'GE_Dish-Washer_512kb.mp4', 74, 'General Electric Dishwasher', 1952),
    row('Mokuba_Is_Cuddly_and_Loves_Classic_TV', 'Coca-Cola_3_512kb.mp4', 103, 'Coca-Cola, No. 3', 1953),
    row('Mary_Hartline_doll', 'Mary_Hartline_Doll_512kb.mp4', 91, 'The Mary Hartline Doll', 1954),
    row('October5-1952-Shampoo', 'FinesseOctober5-1952_512kb.mp4', 96, 'Finesse Shampoo', 1952),
    row('1955MattelMousegetarWithJimmieDodd', '1955 Mattel Mousegetar with Jimmie Dodd.mp4', 61, 'The Mousegetar', 1955),
    row('1958_Chicken_Butt', 'Pudding_512kb.mp4', 64, 'Jell-O Pudding with Johnny Carson', 1958),
    row('1955FlyingSupermanFromKelloggsCornFlakes', "1955 Flying Superman from Kellogg's Corn Flakes.mp4", 61, 'Flying Superman', 1955),
    row('Zeek_The_Amazing_Piece_of_Toast', 'Lucky_Strike_3456789_512kb.mp4', 67, 'Lucky Strike, No. 2', 1955),
    row('Camay', 'Camay_512kb.mp4', 65, 'Camay Soap', 1960),
    row('Lucky_Strike_Kitchen', 'Lucky_Strike_563683_512kb.mp4', 65, 'Lucky Strike', 1955),
    row('Roast_Lamb_with_Gravy', 'Coca-Cola_4_512kb.mp4', 78, 'Coca-Cola, No. 4', 1954),
    row('Coca-Cola_2_Uploaded_By_Prince_Vegeta', 'Coke_Commercial_1954_No2_512kb.mp4', 130, 'Coca-Cola, No. 2', 1954),
    row('Video-Ranger_ring', 'Video-Ranger_ring_512kb.mp4', 83, 'The Video Ranger Ring', 1950),
    row('1959RemcoMovielandDriveInTheaterWithPattyDuke', '1959 Remco Movieland Drive-In Theater with Patty Duke.mp4', 61, 'Movieland Drive-In Theater', 1959),
    row('I_Hate_MyNetworkTV', 'Lilt.mp4', 65, 'Lilt Hair', 1955),
    row('Blue_Cheer', 'Cheer_512kb.mp4', 64, 'Blue Cheer', 1955),
    row('Remington1955', 'RemingtonRandOctober2nd1955_512kb.mp4', 109, 'Remington Rand Shaver', 1955),
    row('1960SimonizInstantCarWaxWithTheThreeStooges', '1960 Simoniz Instant Car Wax with The Three Stooges.mp4', 63, 'Simoniz Instant Car Wax', 1960),
    row('1962RogerMarisActionBaseballGame', '1962 Roger Maris Action Baseball game.mp4', 61, 'Roger Maris Action Baseball', 1962),
    row('Video-Ranger-Ring-3', 'Video-Ranger-Ring2_512kb.mp4', 89, 'The Video Ranger Ring, No. 2', 1950),
    row('KelloggsCommercial3', 'KelloggsCommercial3.mp4', 66, "Kellogg's Commercial, No. 3", 1953),
    row('RemingtonRandWMLStopette', 'RemingtonRandWMLStopette_512kb.mp4', 83, 'Remington Rand and Stopette', 1954),
    row('JFK_Campaign_Ad_1960', 'videoplayback.mp4', 120, 'JFK Campaign Ad', 1960),
    row('KelloggsCommercial2', 'KelloggsCommercial2.mp4', 66, "Kellogg's Commercial, No. 2", 1953),
    row('RemingtonRand2', 'RemingtonShaver21Feb1954_512kb.mp4', 125, 'Remington Rand Shaver, No. 2', 1954),
    row('KnowingHowToShave', 'RemingtonRandStopette2_512kb.mp4', 106, 'Remington Rand and Stopette, No. 2', 1955),
    row('ChesterfieldFatimaCigarettes', 'Chesterfield & Fatima Cigarettes.mp4', 78, 'Chesterfield and Fatima Cigarettes', 1951),
    row('PalmoliveShavingCream', 'Palmolive Shaving Cream.mp4', 216, 'Palmolive Shaving Cream', 1953),
    row('art_clokeys_coke_drive_in_ads', 'Coke_drive_in_ads_SD 360p.ia.mp4', 66, "Art Clokey's Coca-Cola Drive-In Ads", 1953),
  ],
};
