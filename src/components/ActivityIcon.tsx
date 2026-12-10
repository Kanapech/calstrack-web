import {
  BikeIcon,
  DumbbellIcon,
  FlameIcon,
  FootprintsIcon,
  HeartPulseIcon,
  MusicIcon,
  SnowflakeIcon,
  VolleyballIcon,
  WavesIcon,
} from './icons';
import {
  CUSTOM_ACTIVITY_CODE,
  type ActivityPayload,
  type PhysicalActivityType,
} from '../lib/protocol';

type IconComponent = typeof FlameIcon;

/**
 * The activity's icon — the phone app's per-activity glyph at web scale.
 * Not a picture: one stroke icon per family, so the row's tile says what
 * the burn was before the eye reads the name.
 *
 * The compendium's names are free text, so the match runs keyword-first —
 * "Walking, moderate" and "Cycling, stationary" land in their families
 * regardless of which type bucket the sync dropped them in — with the
 * activity's type as the fallback and the flame for everything else
 * (custom entries always wear it: the user's own kcal log has no family).
 */

const KEYWORDS: ReadonlyArray<[RegExp, IconComponent]> = [
  [/swim|water|pool|aqua/, WavesIcon],
  [/bike|cycl|spin/, BikeIcon],
  [/ski|skate|snow|sledd|ice/, SnowflakeIcon],
  [/danc/, MusicIcon],
  [/strength|weight|lift|gym|resist|calisthen|squat|push|pull/, DumbbellIcon],
  [/ball|soccer|football|basket|volley|tennis|handball|rugby|baseball/, VolleyballIcon],
  [/run|jog|walk|stroll|hike/, FootprintsIcon],
  [/stair|ellipt|row|cardio|hiit|jump|rope/, HeartPulseIcon],
];

const BY_TYPE: Partial<Record<PhysicalActivityType, IconComponent>> = {
  bicycling: BikeIcon,
  running: FootprintsIcon,
  waterActivities: WavesIcon,
  winterActivities: SnowflakeIcon,
  dancing: MusicIcon,
  sport: VolleyballIcon,
  conditioningExercise: HeartPulseIcon,
};

export function ActivityIcon({
  activity,
  size = 20,
}: {
  activity: ActivityPayload;
  size?: number;
}) {
  const pa = activity.physicalActivityDBO;
  if (pa.code === CUSTOM_ACTIVITY_CODE) {
    return <FlameIcon width={size} height={size} />;
  }
  const name = (pa.specificActivity ?? '').toLowerCase();
  const Icon =
    KEYWORDS.find(([re]) => re.test(name))?.[1] ??
    BY_TYPE[pa.type] ??
    FlameIcon;
  return <Icon width={size} height={size} />;
}