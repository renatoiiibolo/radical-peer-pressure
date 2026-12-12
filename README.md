# Radical Peer Pressure

An interactive demonstration for PHYSICS 151: Statistical Physics at the University of the Philippines Manila. It asks one question: how can a flock find north when each bird's magnetic compass is badly blurred by radio noise?

**Live demo:** https://renatoiiibolo.github.io/radical-peer-pressure/

![The guided scene: a flock of birds flying poleward under magnetic field lines, a live plot of flock speed, a radio-noise slider and a neighbor switch](assets/screenshot.png)

The short answer the app shows is that a bird's compass is a chemical reaction (a radical pair) whose yield depends on the angle of the magnetic field. Radio-frequency noise flattens that dependence, so each bird's heading gets noisy. If the birds also copy their neighbors, the flock behaves like an Ising magnet near its critical temperature, and a weak cue is amplified into a well-ordered flight.

## Running it

There is nothing to build. Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000
```

then visit http://localhost:8000. The page makes no outside requests: the fonts are included in `fonts/`, so it works offline too.

It runs as is on GitHub Pages (the `.nojekyll` file is there for that). The live demo above is served that way.

## What is in the page

- **The guided scene** at the top. One slider for radio noise, one switch for "birds follow their neighbors", a live plot of flock speed in km per night, and a short predict-then-check guide.
- **About** below it: what the demonstration shows, what it is meant to teach, which parts come from the literature and which we chose, and the statistical physics step by step.
- **The lab** (open it from the nav bar): three acts that take the chain apart. Act 1 is the radical-pair compass and its heading error, Act 2 is how heading errors pile up over a journey, and Act 3 is the Ising flock with a temperature sweep.

## How the model fits together

1. A radical pair has a singlet yield that depends on the angle between the field and the molecule. It is computed from a spin Hamiltonian and stored as a short Legendre series (`js/yieldtable.js`).
2. Counting reaction products is a binomial process, so the heading error goes as 1/sqrt(N) divided by the slope of the yield (Gould and Tobochnik 3.5).
3. The swing of the yield is scaled to the published values for several radical pairs (Hiscock et al. 2019, Table 1), and the number of independent cells is fixed by one anchor: a 26 degree error for the 14-spin flavin-tryptophan pair at N = 1000.
4. A heading error sigma gives a lone bird an average alignment m1 = exp(-sigma^2/2), which is the same as a two-state magnet in a field with tanh(h/T) = m1.
5. The flock is an Ising model on each bird's 7 nearest neighbors, sampled with the Metropolis rule. In mean-field theory T_c = qJ and the susceptibility is chi = (1 - m^2)/(T - qJ(1 - m^2)).
   Mean-field theory overestimates the transition. In our simulation the susceptibility peaks near T = 4.8 J, about 0.63 of the mean-field value of 7.63 J, because neighboring birds are correlated. The page labels its temperature readout as "mean-field T_c" for this reason, and the lab's sweep shows both values.
6. Speed is 150 km a night times the flock's mean alignment.

## What is chosen rather than measured

- The noise slider is a relative scale. 100% is just enough to jam the selected radical pair at 1000 photons per cell. It is not a field strength in any real unit.
- The shape of the yield curve is our one-nucleus curve, rescaled in size to the published swing. The real curves have different shapes.
- The coupling J, the 150 km a night, and the two-state bird are choices made for the demonstration.
- Night-migrating songbirds do not fly in tight flocks, so the Ising coupling stands in for whatever social information they share.
- The flock is treated as being in equilibrium. There are no stopovers and no sun or star cues.

## Layout

```
index.html        the page
css/style.css     all the styling
css/fonts.css     @font-face rules for the bundled fonts
fonts/            Fraunces, IBM Plex Sans and IBM Plex Mono (OFL, see fonts/OFL.txt)
assets/           favicon, link-preview image and the README screenshots
js/physics.js     the physics, with no drawing code
js/yieldtable.js  radical-pair yield table (generated, see tools/)
js/shared.js      small helpers: plots, start-up, passing values between parts
js/scene.js       the guided scene
js/act1.js        lab, Act 1
js/act2.js        lab, Act 2
js/act3.js        lab, Act 3
tests/index.html  checks of the physics against textbook results
tools/            Python that generates js/yieldtable.js
CITATION.cff      how to cite this repository
```

To run the tests, serve the folder as above and open `tests/`. The page title reads "TESTS PASS" when every check passes.

To regenerate the yield table (needs numpy):

```
cd tools
python3 make_yield_table.py
```

## Sources

- H. G. Hiscock et al. (2019), Navigating at night: fundamental limits on the sensitivity of radical pair magnetoreception under dim light, Quarterly Reviews of Biophysics. https://doi.org/10.1017/S0033583519000076
- S. Engels et al. (2014), Anthropogenic electromagnetic noise disrupts magnetic compass orientation in a migratory bird, Nature 509, 353. https://doi.org/10.1038/nature13290
- B. Leberecht et al. (2022), Broadband 75-85 MHz radiofrequency fields disrupt magnetic compass orientation in night-migratory songbirds consistent with a flavin-based radical pair magnetoreceptor, Journal of Comparative Physiology A 208, 97. https://doi.org/10.1007/s00359-021-01537-8
- M. Procopio and T. Ritz (2016), Inhomogeneous ensembles of radical pairs in chemical compasses, Scientific Reports 6, 35443. https://doi.org/10.1038/srep35443
- W. Bialek et al. (2012), Statistical mechanics for natural flocks of birds, PNAS 109, 4786 (preprint 2011, arXiv:1107.0604). https://doi.org/10.1073/pnas.1118633109
- V. N. Binhi (2018), A limit in the dynamic increase in the accuracy of group migration, BioSystems 166, 19. https://doi.org/10.1016/j.biosystems.2018.02.003
- H. Gould and J. Tobochnik, Statistical and Thermal Physics (2010).

We found no earlier study that connects radical-pair counting noise to a heading error and then to the response of an Ising flock. Our search was not exhaustive, so treat that as "we did not find one".

## Authors

Renato III Fernan Bolo, Abraham Joel Gaddi, Miel Gabriel Lagdan, Crisleo John II Martinito, Venessa Joy Urquico and Chariz Vanzuela.

Made for PHYSICS 151: Statistical Physics, taught by Mr. Ramon Jose C. Bagunu, at the University of the Philippines Manila.

## License

The code is MIT licensed (see `LICENSE`). The bundled fonts keep their own license, the SIL Open Font License 1.1 (see `fonts/OFL.txt`).
