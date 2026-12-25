import type { Point } from '../geo.ts'

// North-up survey grid. The scallops face the garden. The straight back
// of the pavilion faces the continuous terrace wall across the spa drive.
export const spaOrigin: Point = [620, 1002]
// Estimated from the pool-facing aerial. A full band of white wall with
// narrow openings is visible above the low red canopy on the guest walk.
export const spaRoofHeight = 7.65
export const spaCanopyHeight = 4.47
export const doorStation = 1.5
export const columnStations = [1, 3, 5.83, 6.67, 7.33, 8, 9, 10.5]
export const columnInset = 0.54
export const spaRoof: Point[] = [
  [604, 1014], [614, 1014], [628, 1011], [639, 1003],
  [646, 991], [646, 978], [640, 974], [633, 971],
  [639, 962], [642, 955], [633, 953], [625, 957],
  [619, 971], [615, 971], [612, 980], [608, 985],
]
// The canopy has a short curved return over the south approach and a
// much wider sweep along the guest walk. Its inner edge tucks into the roof.
export const spaCanopy: Point[] = [
  [604, 1014], [613, 1018], [625, 1025], [633, 1037],
  [637, 1048], [644, 1045], [651, 1040], [664, 1022],
  [670, 1006], [671, 980], [657, 958], [641, 953],
  [631, 958], [628, 978], [631, 995], [620, 1007],
]
// The long side of the basin runs parallel to the cottage terrace. The
// opposite bank curves back to leave the covered approach to the doors open.
export const spaWater: Point[] = [
  [604, 1023], [600, 1031], [596, 1048], [598, 1050],
  [610, 1045], [619, 1039], [617, 1032], [610, 1024],
]
// Green return at the southern point of the enclosure. The curved back
// abuts the terrace wall and the east side stops just short of the door walk.
export const spaGarden: Point[] = [
  [601, 1020], [597, 1037], [591, 1054], [588, 1064],
  [611, 1066], [625, 1056], [636, 1047], [631, 1035],
  [623, 1027], [612, 1022],
]
