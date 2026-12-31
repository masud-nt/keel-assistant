// One file per icon: importing the package itself would put all 1,600 of them in the app.
import account from "lucide-react-native/icons/circle-user-round";
import alarm from "lucide-react-native/icons/alarm-clock";
import archive from "lucide-react-native/icons/archive";
import arrowRight from "lucide-react-native/icons/arrow-right";
import arrowUp from "lucide-react-native/icons/arrow-up";
import back from "lucide-react-native/icons/arrow-left";
import bell from "lucide-react-native/icons/bell";
import bulb from "lucide-react-native/icons/lightbulb";
import calendar from "lucide-react-native/icons/calendar";
import calendarDays from "lucide-react-native/icons/calendar-days";
import camera from "lucide-react-native/icons/camera";
import chart from "lucide-react-native/icons/chart-no-axes-column";
import check from "lucide-react-native/icons/check";
import chevronDown from "lucide-react-native/icons/chevron-down";
import chevronRight from "lucide-react-native/icons/chevron-right";
import circle from "lucide-react-native/icons/circle";
import clock from "lucide-react-native/icons/clock";
import close from "lucide-react-native/icons/x";
import cloudOff from "lucide-react-native/icons/cloud-off";
import copy from "lucide-react-native/icons/copy";
import decision from "lucide-react-native/icons/signpost";
import edit from "lucide-react-native/icons/pencil";
import flag from "lucide-react-native/icons/flag";
import focus from "lucide-react-native/icons/timer";
import folder from "lucide-react-native/icons/folder";
import gear from "lucide-react-native/icons/settings-2";
import hourglass from "lucide-react-native/icons/hourglass";
import image from "lucide-react-native/icons/image";
import layers from "lucide-react-native/icons/layers";
import library from "lucide-react-native/icons/library-big";
import link from "lucide-react-native/icons/link";
import list from "lucide-react-native/icons/list-checks";
import lock from "lucide-react-native/icons/lock";
import mic from "lucide-react-native/icons/mic";
import moon from "lucide-react-native/icons/moon";
import more from "lucide-react-native/icons/ellipsis";
import move from "lucide-react-native/icons/calendar-arrow-up";
import note from "lucide-react-native/icons/file-text";
import palette from "lucide-react-native/icons/palette";
import pause from "lucide-react-native/icons/pause";
import people from "lucide-react-native/icons/users-round";
import person from "lucide-react-native/icons/user-round";
import play from "lucide-react-native/icons/play";
import phone from "lucide-react-native/icons/smartphone";
import plus from "lucide-react-native/icons/plus";
import repeat from "lucide-react-native/icons/repeat";
import reply from "lucide-react-native/icons/message-square";
import retry from "lucide-react-native/icons/rotate-cw";
import search from "lucide-react-native/icons/search";
import share from "lucide-react-native/icons/share-2";
import sparkle from "lucide-react-native/icons/wand-sparkles";
import speaker from "lucide-react-native/icons/volume-2";
import split from "lucide-react-native/icons/list-tree";
import stop from "lucide-react-native/icons/square";
import sun from "lucide-react-native/icons/sun";
import sunrise from "lucide-react-native/icons/sunrise";
import talk from "lucide-react-native/icons/messages-square";
import trash from "lucide-react-native/icons/trash-2";
import download from "lucide-react-native/icons/download";
import key from "lucide-react-native/icons/key-round";
import leave from "lucide-react-native/icons/log-out";
import mail from "lucide-react-native/icons/mail";
import shield from "lucide-react-native/icons/shield-check";
import vibrate from "lucide-react-native/icons/vibrate";
import tool from "lucide-react-native/icons/blocks";
import undo from "lucide-react-native/icons/undo-2";

export const icons = {
  account, alarm, archive, arrowRight, arrowUp, back, bell, bulb, calendar, calendarDays, camera, chart, check, chevronDown, chevronRight, circle, clock, close, cloudOff, copy, decision, download, edit, flag, focus, folder,
  gear, hourglass, image, key, layers, leave, library, link, list, lock, mail, mic, moon, more, move, note, palette, pause, people, person, phone, play, plus, repeat, reply, retry, search, share, shield, sparkle, speaker, split, stop, sun, sunrise,
  talk, tool, trash, undo, vibrate,
};
export type IconName = keyof typeof icons;

const KIND_ICONS: Record<string, IconName> = { task: "circle", event: "calendar", idea: "bulb", note: "note", decision: "decision", person: "person", image: "image", project: "folder", link: "link", discussion: "talk", preference: "sparkle", timer: "focus", habit: "repeat", tool: "tool", type: "layers" };
export const kindIcon = (kind: string): IconName => KIND_ICONS[kind] ?? "note";
