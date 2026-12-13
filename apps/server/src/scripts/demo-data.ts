/**
 * Building blocks for the demo seed: a seeded random source, date arithmetic on 'YYYY-MM-DD'
 * strings, and made-up people. Nothing here touches the database, and nothing uses
 * Math.random: the same seed always gives the same people.
 */

/** mulberry32: small, fast and good enough for demo data. */
export function createRng(seed: number) {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    /** A float in [0, 1). */
    next,
    /** An integer in [min, max], both included. */
    int: (min: number, max: number): number => min + Math.floor(next() * (max - min + 1)),
    chance: (probability: number): boolean => next() < probability,
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!,
    shuffle<T>(items: readonly T[]): T[] {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j]!, out[i]!];
      }
      return out;
    },
  };
}
export type Rng = ReturnType<typeof createRng>;

// ---------------------------------------------------------------- dates
const DAY_MS = 24 * 60 * 60 * 1000;
const asUtc = (date: string): number => Date.parse(`${date}T00:00:00Z`);

export const addDays = (date: string, days: number): string =>
  new Date(asUtc(date) + days * DAY_MS).toISOString().slice(0, 10);

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string): number =>
  Math.round((asUtc(to) - asUtc(from)) / DAY_MS);

/** The later and the earlier of two 'YYYY-MM-DD' dates, which sort as text. */
export const later = (a: string, b: string): string => [a, b].sort().at(-1)!;
export const earlier = (a: string, b: string): string => [a, b].sort()[0]!;

export const isSunday = (date: string): boolean => new Date(asUtc(date)).getUTCDay() === 0;

/** The centre is closed on Sundays, so a date that lands on one moves to the Monday. */
export const skipSunday = (date: string): string => (isSunday(date) ? addDays(date, 1) : date);

// ---------------------------------------------------------------- people
interface Community {
  boys: string[];
  girls: string[];
  surnames: string[];
  men: string[];
  women: string[];
}

const HINDU: Community = {
  boys: ['Aarav', 'Vihaan', 'Aditya', 'Rohan', 'Atharv', 'Om', 'Shreyas', 'Tejas', 'Yash', 'Arjun'],
  girls: [
    'Ananya',
    'Saanvi',
    'Riya',
    'Sneha',
    'Pooja',
    'Kavya',
    'Isha',
    'Diya',
    'Shravani',
    'Pranjal',
  ],
  surnames: [
    'Sharma',
    'Patil',
    'Deshmukh',
    'Kulkarni',
    'Joshi',
    'Jadhav',
    'More',
    'Pawar',
    'Shinde',
    'Gaikwad',
  ],
  men: ['Rajesh', 'Sanjay', 'Prakash', 'Anil', 'Suresh', 'Vijay', 'Ramesh', 'Dinesh'],
  women: ['Sunita', 'Anita', 'Meena', 'Rekha', 'Kavita', 'Sangeeta', 'Jyoti', 'Vandana'],
};
const MUSLIM: Community = {
  boys: ['Ayaan', 'Zaid', 'Faizan', 'Imran', 'Arman', 'Rehan', 'Danish', 'Sufiyan', 'Aaqib'],
  girls: ['Zoya', 'Fatima', 'Aisha', 'Sana', 'Hiba', 'Maryam', 'Alina', 'Rukhsar', 'Zainab'],
  surnames: ['Khan', 'Shaikh', 'Ansari', 'Sayyed', 'Pathan', 'Qureshi', 'Mulla', 'Inamdar'],
  men: ['Salim', 'Irfan', 'Javed', 'Aslam', 'Farooq', 'Nasir', 'Rafiq', 'Imtiyaz'],
  women: ['Shabana', 'Nazia', 'Rubina', 'Farzana', 'Shaheen', 'Yasmin', 'Nasreen', 'Razia'],
};
const CHRISTIAN: Community = {
  boys: ['Joshua', 'Nathan', 'Aaron', 'Joel', 'Ethan', 'Samuel', 'Ryan', 'Dylan'],
  girls: ['Priya', 'Alina', 'Sharon', 'Esther', 'Rachel', 'Jennifer', 'Angel', 'Sheryl'],
  surnames: ["D'Souza", 'Fernandes', 'Pereira', 'Gonsalves', 'Rodrigues', 'Lobo', 'Dias'],
  men: ['Anthony', 'Joseph', 'Francis', 'Peter', 'Thomas', 'Michael', 'Cyril'],
  women: ['Maria', 'Mary', 'Sheila', 'Grace', 'Lydia', 'Agnes', 'Rita'],
};
const SIKH: Community = {
  boys: ['Harpreet', 'Gurpreet', 'Jaspreet', 'Arshdeep', 'Manveer', 'Karan'],
  girls: ['Simran', 'Gurleen', 'Jasleen', 'Navneet', 'Manpreet', 'Harleen'],
  surnames: ['Gill', 'Sandhu', 'Dhillon', 'Bajwa', 'Grewal', 'Randhawa'],
  men: ['Baljit', 'Jaswinder', 'Kuldeep', 'Sukhdev', 'Harbhajan'],
  women: ['Paramjit', 'Kulwant', 'Surinder', 'Balwinder', 'Harjinder'],
};
const GUJARATI: Community = {
  boys: ['Mihir', 'Dhruv', 'Harsh', 'Parth', 'Jay', 'Krish', 'Neel', 'Smit'],
  girls: ['Riddhi', 'Khushi', 'Dhara', 'Hetvi', 'Mansi', 'Nidhi', 'Krisha', 'Jiya'],
  surnames: ['Shah', 'Mehta', 'Jain', 'Doshi', 'Parekh', 'Gandhi', 'Bhatt'],
  men: ['Hitesh', 'Nilesh', 'Jignesh', 'Paresh', 'Mukesh', 'Ketan'],
  women: ['Hetal', 'Kajal', 'Bhavna', 'Dipti', 'Nayna', 'Rupal'],
};
// Repeated entries are the weighting: mostly Hindu, then Muslim and Gujarati, some of the others.
const COMMUNITIES = [HINDU, HINDU, HINDU, MUSLIM, MUSLIM, GUJARATI, GUJARATI, CHRISTIAN, SIKH];

const SCHOOLS = [
  'Sunrise English School',
  "St. Mary's High School",
  'Mahatma Gandhi Vidyalaya',
  'City Public School',
  'Zilla Parishad High School',
  'Little Flower High School',
  'Modern English School',
  'Saraswati Vidya Mandir',
];
const SOCIETIES = [
  'Laxmi Apartments',
  'Shree Residency',
  'Gokul Heights',
  'Sai Krupa Society',
  'Ganesh Colony',
  'Riverside Park',
  'Omkar Towers',
  'Green Valley',
];
const AREAS = [
  'Gandhi Nagar',
  'Shivaji Chowk',
  'College Road',
  'Market Yard',
  'Station Road',
  'Indira Colony',
];

export interface StudentProfile {
  name: string;
  gender: 'male' | 'female';
  dob: string;
  school: string;
  address: string;
  fatherName: string;
  fatherPhone: string;
  motherName: string;
  motherPhone: string | null;
  altPhone: string | null;
  primaryContact: 'father' | 'mother';
}

/**
 * Makes one student after another; no two share a name or a phone number. Every number is
 * 90000xxxxx (never 9000000001/2, the demo owner and staff), so none can ring a real person.
 */
export function createPeople(rng: Rng) {
  const names = new Set<string>();
  const phones = new Set<string>();
  const phone = (): string => {
    let number: string;
    do number = `90000${rng.int(10000, 99999)}`;
    while (phones.has(number));
    phones.add(number);
    return number;
  };

  /** `birthYear` is the earlier of the two years a student of this class may have been born in. */
  return (birthYear: number): StudentProfile => {
    const community = rng.pick(COMMUNITIES);
    const gender = rng.chance(0.5) ? 'male' : 'female';
    let first: string;
    let surname: string;
    let name: string;
    do {
      first = rng.pick(gender === 'male' ? community.boys : community.girls);
      surname = rng.pick(community.surnames);
      name = `${first} ${surname}`;
    } while (names.has(name));
    names.add(name);

    const motherPhone = rng.chance(0.7) ? phone() : null;
    const day = String(rng.int(1, 28)).padStart(2, '0');
    const month = String(rng.int(1, 12)).padStart(2, '0');
    return {
      name,
      gender,
      dob: `${birthYear + rng.int(0, 1)}-${month}-${day}`,
      school: rng.pick(SCHOOLS),
      address: `${rng.int(1, 60)}, ${rng.pick(SOCIETIES)}, ${rng.pick(AREAS)}, Nashik`,
      fatherName: `${rng.pick(community.men)} ${surname}`,
      fatherPhone: phone(),
      motherName: `${rng.pick(community.women)} ${surname}`,
      motherPhone,
      altPhone: rng.chance(0.15) ? phone() : null,
      primaryContact: motherPhone && rng.chance(0.3) ? 'mother' : 'father',
    };
  };
}
