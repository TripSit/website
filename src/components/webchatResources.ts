// The webchat's resources panel. Drawn from TripBot's /hr and /triptoys lists, with links checked by hand
// (December 2026); the trip toys leave out the strobe illusion, a dead link and an archived demo.
export type Resource = { name: string; description: string; href: string };
export type ResourceGroup = {
  id: string;
  title: string;
  intro: string;
  items: Resource[];
};

// The 5-4-3-2-1 exercise from TripBot's /hr grounding.
export const groundingSteps = [
  "Name 5 things you can see around you.",
  "Find 4 things you can touch, and notice how they feel.",
  "Listen for 3 things you can hear.",
  "Notice 2 things you can smell.",
  "Notice 1 thing you can taste.",
];

export const resourceGroups: ResourceGroup[] = [
  {
    id: "music",
    title: "Music",
    intro: "Calm playlists to put on in the background.",
    items: [
      {
        name: "Psychedelic Therapy Playlist 1",
        description:
          "By Mendel Kaelen, who researches music in psychedelic therapy (Spotify)",
        href: "https://open.spotify.com/playlist/2mT6LpOU4ipJ0BkoCigAiw",
      },
      {
        name: "Peaceful Piano",
        description: "Gentle solo piano (Spotify)",
        href: "https://open.spotify.com/playlist/37i9dQZF1DX4sWSpwq3LiO",
      },
      {
        name: "Peaceful Meditation",
        description: "Slow ambient music (Spotify)",
        href: "https://open.spotify.com/playlist/37i9dQZF1DWZqd5JICZI0u",
      },
      {
        name: "lofi hip hop radio",
        description: "Relaxed beats, streaming all day (YouTube)",
        href: "https://www.youtube.com/watch?v=jfKfPfyJRdk",
      },
      {
        name: "Weightless",
        description: "A slow ambient track by Marconi Union (YouTube)",
        href: "https://www.youtube.com/watch?v=UfcAVejslrU",
      },
    ],
  },
  {
    id: "toys",
    title: "Trip toys",
    intro: "Gentle things to look at and play with.",
    items: [
      {
        name: "Weavesilk",
        description: "Draw flowing, glowing art",
        href: "https://weavesilk.com/",
      },
      {
        name: "Arkadia",
        description: "A never-ending psychedelic forest",
        href: "https://arkadia.xyz/",
      },
      {
        name: "Chromoscope",
        description: "Explore the night sky",
        href: "https://www.chromoscope.net/",
      },
      {
        name: "A Soft Murmur",
        description: "Mix your own background sounds",
        href: "https://asoftmurmur.com/",
      },
      {
        name: "myNoise",
        description: "Ambient sounds, from rain to a purring kitten",
        href: "https://mynoise.net/",
      },
      {
        name: "Plink",
        description: "Make music with other people",
        href: "https://dinahmoelabs.com/_plink/",
      },
      {
        name: "Patatap",
        description: "Press keys for sounds and shapes",
        href: "https://www.patatap.com/",
      },
      {
        name: "Puddle",
        description: "Play with paint-like sound waves",
        href: "https://iridescentpuddle.com/",
      },
      {
        name: "A Way To Go",
        description: "Draw lines and walk through a forest of music",
        href: "https://a-way-to-go.com/",
      },
      {
        name: "WebGL Water",
        description: "Make ripples in a pool",
        href: "https://madebyevan.com/webgl-water/",
      },
      {
        name: "Neon Flames",
        description: "Paint glowing nebulas",
        href: "https://29a.ch/sandbox/2011/neonflames/",
      },
      {
        name: "Fluids",
        description: "Stir colourful fluid",
        href: "https://haxiomic.github.io/GPU-Fluid-Experiments/html5/",
      },
      {
        name: "Particle Dream",
        description: "Drift through colourful fractals",
        href: "https://www.iamnop.com/particles/",
      },
      {
        name: "Cosmic Symbolism",
        description: "A never-ending cosmic zoom",
        href: "https://www.cosmic-symbolism.com/",
      },
      {
        name: "Hop Along",
        description: "A never-ending orbit visualizer",
        href: "https://iacopoapps.appspot.com/hopalongwebgl/",
      },
      {
        name: "Harmony",
        description: "Sketch with different brushes and colours",
        href: "https://mrdoob.com/#/120/harmony",
      },
      {
        name: "Patterns",
        description: "Chris Shier’s looping animations",
        href: "https://csh.bz/",
      },
      {
        name: "Hello Run",
        description: "A colourful game with music",
        href: "https://helloenjoy.itch.io/hellorun",
      },
      {
        name: "Lights",
        description: "A musical journey to Ellie Goulding’s Lights",
        href: "https://helloenjoy.itch.io/lights",
      },
    ],
  },
  {
    id: "info",
    title: "Harm reduction",
    intro: "Information to look things up for yourself.",
    items: [
      {
        name: "TripSit factsheets",
        description: "Effects, doses and safety for each substance",
        href: "/factsheets",
      },
      {
        name: "Combination chart",
        description: "Which substances are risky together",
        href: "/combo",
      },
      {
        name: "TripSit wiki",
        description: "Guides from the TripSit community",
        href: "https://wiki.tripsit.me/wiki/Main_Page",
      },
      {
        name: "Using a reagent test kit",
        description: "Step-by-step instructions (DanceSafe)",
        href: "https://dancesafe.org/testing-kit-instructions/",
      },
      {
        name: "Fentanyl test strips",
        description: "How and why to use them (DanceSafe)",
        href: "https://dancesafe.org/fentanyl/",
      },
    ],
  },
  {
    id: "talk",
    title: "Other places to talk",
    intro:
      "If this is a medical emergency, contact your local emergency services.",
    items: [
      {
        name: "Fireside Project",
        description: "Psychedelic peer support by phone or text",
        href: "https://firesideproject.org/",
      },
      {
        name: "Warm lines",
        description: "Non-crisis mental health support (US directory)",
        href: "https://warmline.org/warmdir.html#directory",
      },
      {
        name: "Poison Control (US)",
        description: "(800) 222-1222, or online",
        href: "https://www.poison.org",
      },
      {
        name: "Never Use Alone (US)",
        description: "(800) 484-3731",
        href: "https://neverusealone.com",
      },
      {
        name: "National Overdose Response Service (Canada)",
        description: "1 (888) 688-6677",
        href: "https://www.nors.ca",
      },
      {
        name: "Talk to Frank (UK)",
        description: "0300 123 6600, or live chat",
        href: "https://www.talktofrank.com",
      },
    ],
  },
];
