import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useEffect, useState } from 'react';
import {
  BackHandler,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Header } from '@/components/Common/header';
import { showToast } from '@/components/Common/Toast';
import { useApp } from '@/Context/AppContext';
import { useAuth } from '@/Context/AuthContext';
import { APP_NAME, APP_VERSION, SUPPORT_EMAIL } from '@/constants/appInfo';
import { theme, ThemeColors } from '@/Theme/Index';
import { useAppTheme, useThemedStyles } from '@/Theme/ThemeProvider';
import { SupportSheet, SupportSheetModal } from '@/modal/supportSheetModal';
import { normalize } from '@/storage/searchHistory';
import { isServerNotConnected, sendSupportRequest, SupportRequestType } from '@/services/sunoApi';
import { DetailRow } from './AccountPage';
import { SectionTitle } from './ProfilePage';

type SupportItem = {
  /** Also the message's type on the server (POST /v1/support). */
  id: SupportRequestType;
  title: string;
  subtitle: string;
  icon: keyof typeof MaterialIcons.glyphMap;
  /** "help": Get help (something's wrong); "ideas": Share ideas. */
  group: 'help' | 'ideas';
  /** The bottom sheet the row opens (nothing goes straight to the email app). */
  sheet: SupportSheet;
};

/** Help & Support's Support lists: each row opens its sheet; Send there writes the email. */
const SUPPORT_ITEMS: SupportItem[] = [
  {
    id: 'problem',
    title: 'Report a Problem',
    subtitle: 'Something not working?',
    icon: 'bug-report',
    group: 'help',
    sheet: {
      title: 'Report a Problem',
      subtitle: "Tell us what went wrong and we'll look into it.",
      fields: [
        {
          key: 'area',
          label: "What's it about?",
          placeholder: '',
          required: true,
          choices: ['Playing stories', 'Family voices', 'Create story', 'Login & account', 'Notifications', 'Widget', 'Other'],
        },
        { key: 'what', label: 'What happened?', placeholder: 'e.g. The story stopped after a few seconds', required: true },
        { key: 'steps', label: 'Steps to repeat it', placeholder: 'e.g. Open a story → tap Play → wait' },
      ],
    },
  },
  {
    id: 'contact',
    title: 'Contact Support',
    subtitle: 'Email the Suno team',
    icon: 'support-agent',
    group: 'help',
    sheet: {
      title: 'Contact Support',
      subtitle: "Ask us anything; we'll reply by email.",
      fields: [{ key: 'message', label: 'Your message', placeholder: 'How can we help?', required: true }],
    },
  },
  {
    id: 'feedback',
    group: 'ideas',
    title: 'Send Feedback',
    subtitle: 'Tell us what you think',
    icon: 'feedback',
    sheet: {
      title: 'Send Feedback',
      subtitle: 'Tell us what you think of Suno.',
      fields: [
        { key: 'feedback', label: 'Your feedback', placeholder: 'What do you like? What could be better?', required: true },
      ],
    },
  },
  {
    id: 'rating',
    title: 'Rate App',
    subtitle: 'Rate Suno',
    icon: 'star-outline',
    group: 'ideas',
    sheet: {
      title: 'Rate Suno',
      subtitle: 'How do you like Suno so far?',
      rating: true,
      fields: [{ key: 'comment', label: 'Tell us more', placeholder: 'What made you pick this rating?' }],
    },
  },
  {
    id: 'feature',
    title: 'Suggest a Feature',
    subtitle: 'Ideas to make Suno better',
    icon: 'lightbulb-outline',
    group: 'ideas',
    sheet: {
      title: 'Suggest a Feature',
      subtitle: 'Ideas to make Suno better.',
      fields: [
        { key: 'idea', label: 'Your idea', placeholder: 'e.g. A bedtime playlist that plays 3 stories', required: true },
        { key: 'why', label: 'How it would help', placeholder: 'e.g. My child falls asleep faster' },
      ],
    },
  },
  {
    id: 'story_request',
    title: 'Request a Story',
    subtitle: "A story you'd like in Suno",
    icon: 'auto-stories',
    group: 'ideas',
    sheet: {
      title: 'Request a Story',
      subtitle: "A story you'd like us to add.",
      fields: [
        { key: 'idea', label: 'Story idea', placeholder: 'e.g. A little elephant who is afraid of water', required: true },
        { key: 'age', label: "Child's age", placeholder: 'e.g. 5', singleLine: true, keyboardType: 'number-pad' },
        { key: 'language', label: 'Language', placeholder: 'Hindi, English or Hinglish', singleLine: true },
      ],
    },
  },
];

const SUPPORT_GROUPS: Array<{ group: SupportItem['group']; title: string }> = [
  { group: 'help', title: 'Get help' },
  { group: 'ideas', title: 'Share ideas' },
];

type FaqTopic = 'playing' | 'voices' | 'account' | 'notifications' | 'widget';

/** The FAQ's topic cards, in page order. */
const FAQ_TOPICS: Array<{ topic: FaqTopic; title: string }> = [
  { topic: 'playing', title: 'Playing stories' },
  { topic: 'voices', title: 'Family voices' },
  { topic: 'account', title: 'Account & security' },
  { topic: 'notifications', title: 'Notifications' },
  { topic: 'widget', title: 'Widget' },
];

/** Search → open, nothing typed yet: tap one instead of typing. */
const SUGGESTED_SEARCHES = ['Login', 'Notifications', 'Voice', 'Sleep timer', 'Widget', 'Password', 'Account'];

/** Each question's topic card (by question; a question not listed goes under Playing stories). */
const TOPIC_OF: Record<string, FaqTopic> = {
  'How do I add a family voice?': 'voices',
  'How do I use the home screen widget?': 'widget',
  'How do I switch or add accounts?': 'account',
  'How do I change my password?': 'account',
  'Where can I see where my account is logged in?': 'account',
  'How do I log out another phone?': 'account',
  'Why does Login activity say "Showing this phone only"?': 'account',
  'Why does Login activity show a city?': 'account',
  'What happens when I deactivate my account?': 'account',
  'How do I delete my account?': 'account',
  'What is the bell on Home?': 'notifications',
  'What does "Not my device" do?': 'notifications',
  "Why don't I get login notifications?": 'notifications',
};
const topicOf = (question: string): FaqTopic => TOPIC_OF[question] ?? 'playing';

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `text` with every match of `query` (any case) bold in the accent colour. */
const Highlight: React.FC<{ text: string; query: string; style: object; markStyle: object }> = ({
  text,
  query,
  style,
  markStyle,
}) => {
  const needle = query.trim().replace(/\s+/g, ' ');
  if (!needle) return <Text style={style}>{text}</Text>;
  const parts = text.split(new RegExp(`(${escapeRegExp(needle)})`, 'gi'));
  return (
    <Text style={style}>
      {parts.map((part, index) =>
        // split with one capture group: the matches are at the odd places.
        index % 2 === 1 ? (
          <Text key={index} style={markStyle}>
            {part}
          </Text>
        ) : (
          part
        ),
      )}
    </Text>
  );
};

/** Questions about what Suno really does (kept in step with the app's own screens and labels). */
const FAQS: Array<{ question: string; answer: string }> = [
  {
    question: 'How do I add a family voice?',
    answer:
      'Open the Voices tab and tap Add family voice. Record your voice, then tap Save Voice. It shows "Preparing voice…" until it is ready to narrate stories.',
  },
  {
    question: 'Why does a story play in System Voice?',
    answer:
      "When the family voice isn't ready yet, or the server isn't connected or stops responding, Suno goes on in your phone's own voice, so the story never stops.",
  },
  {
    question: 'What does "Server not connected" mean?',
    answer:
      "Suno can't reach its server. Check your internet connection. Family voices and new stories need the server; stories in System Voice still play.",
  },
  {
    question: 'How does the Sleep timer work?',
    answer:
      "Go to Profile → Sleep timer and pick the days and the start and end time. In that window stories pause and won't start until it ends.",
  },
  {
    question: 'How do I use the home screen widget?',
    answer:
      'Long-press your home screen, tap Widgets and add Suno Story. Play / pause, previous / next and the albums work without opening Suno.',
  },
  {
    question: 'Why did my story pause when another app played?',
    answer:
      'Only one app plays at a time: when music or a video starts, Suno pauses. Press play in Suno to go on.',
  },
  {
    question: 'How do I switch or add accounts?',
    answer:
      'Long-press your avatar on Home to switch account. To add one, go to Profile → Add Account.',
  },
  {
    question: 'How do I change my password?',
    answer:
      'Go to Profile → Security → Change password. Enter your current password and the new one. Your other phones are logged out after the change.',
  },
  {
    question: 'Where can I see where my account is logged in?',
    answer:
      'Go to Profile → Security → Login activity. The top card shows this phone. Recent logins lists your logins on all your phones, grouped by day and marked Active or Logged out.',
  },
  {
    question: 'How do I log out another phone?',
    answer:
      'Login activity → Recent logins → Select. Pick the Active logins (or Select all active) and tap Log out. Pick this phone too and you are logged out here as well.',
  },
  {
    question: 'Why does Login activity say "Showing this phone only"?',
    answer:
      "Suno can't reach its server, so only the logins saved on this phone are shown. Logging out other phones needs the internet.",
  },
  {
    question: 'Why does Login activity show a city?',
    answer:
      "After you log in, Suno asks for your approximate location. Allow it and that login shows your city; deny it and it shows Location unknown. Only the city name is saved, never your exact position. You can turn it off any time in Settings → Apps → Suno → Permissions → Location.",
  },
  {
    question: 'What is the bell on Home?',
    answer:
      'It tells you when your account logs in on another phone. Tap it to open Notifications, then tap "Yes, it\'s me" to clear the alert, or "Not my device" if it wasn\'t you. Answered alerts stay under Earlier; swipe one to remove it, or tap Clear all.',
  },
  {
    question: 'What does "Not my device" do?',
    answer:
      'That phone is logged out right away. Suno then offers Change password, since someone may know your password.',
  },
  {
    question: "Why don't I get login notifications?",
    answer:
      "Allow notifications for Suno in your phone's Settings (Apps → Suno → Notifications → Login alerts). With Suno closed, Android checks about every 15 minutes, and not at all after a Force stop. Make sure you have the latest version of Suno.",
  },
  {
    question: 'What happens when I deactivate my account?',
    answer:
      'My account → Account management → Deactivate account. You are logged out on all your phones and the account pauses for 7 days; your voices and stories are kept. Log in again and tap Log in on the message to reactivate it.',
  },
  {
    question: 'How do I delete my account?',
    answer:
      "My account → Account management → Delete account. Pick a reason, enter your password and tap Delete permanently. The account and its family voices are deleted after 7 days. Log in before then and confirm to cancel the deletion.",
  },
  {
    question: 'Where are my recently played stories?',
    answer: 'Open a story, tap ⋮ in the player and choose Recently played. Swipe a story to remove it.',
  },
  {
    question: 'What are Albums?',
    answer:
      'In the player, tap ⋮ → Albums: your stories grouped by language. Play from an album and Next / Previous stay inside it.',
  },
];

/** One question: tap to show or hide its answer. While searching, the typed words are
 * highlighted. */
const FaqItem: React.FC<{
  question: string;
  answer: string;
  open: boolean;
  onToggle: () => void;
  query: string;
}> = ({ question, answer, open, onToggle, query }) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  return (
    <View>
      <Pressable
        style={({ pressed }) => [styles.questionRow, pressed && styles.rowPressed]}
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={question}>
        <MaterialIcons name="help-outline" size={22} color={colors.primary} />
        <Highlight text={question} query={query} style={styles.question} markStyle={styles.mark} />
        <MaterialIcons name={open ? 'expand-less' : 'expand-more'} size={24} color={colors.textMuted} />
      </Pressable>
      {open ? <Highlight text={answer} query={query} style={styles.answer} markStyle={styles.mark} /> : null}
    </View>
  );
};

/** One Get help / Share ideas row: opens its sheet. */
const SupportRow: React.FC<{ item: SupportItem; onPress: () => void; query: string }> = ({
  item,
  onPress,
  query,
}) => {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useAppTheme();
  return (
    <Pressable
      style={({ pressed }) => [styles.contactRow, pressed && styles.rowPressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}, ${item.subtitle}`}>
      <MaterialIcons name={item.icon} size={22} color={colors.primary} />
      <View style={styles.contactText}>
        <Highlight text={item.title} query={query} style={styles.contactTitle} markStyle={styles.mark} />
        <Highlight text={item.subtitle} query={query} style={styles.contactEmail} markStyle={styles.mark} />
      </View>
      <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} />
    </Pressable>
  );
};

/** Help & Support (Profile → Help & Support): support emails, FAQs and the app version. */
export const HelpScreen: React.FC = () => {
  // Ends above the floating mini player while it shows, else a small gap.
  const bottomSpace = useContentBottomSpace();
  const { setCurrentScreen } = useApp();
  const { user } = useAuth();
  const { colors, scheme } = useAppTheme();
  const styles = useThemedStyles(makeStyles);
  // The row whose sheet is open; kept after closing, so the sheet's text stays while it slides away.
  const [sheetItem, setSheetItem] = useState<SupportItem | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  // FAQ: one answer open at a time, and a search over questions and answers.
  const [openQuestion, setOpenQuestion] = useState<string | null>(null);
  const [query, setQueryState] = useState('');
  // While searching every matching answer shows; these are the ones closed by a tap.
  const [closedInSearch, setClosedInSearch] = useState<string[]>([]);
  const setQuery = (text: string) => {
    setQueryState(text);
    setClosedInSearch([]);
  };
  // Header 🔍 (as on Albums / Favorites): opens the search box under the header.
  const [searchOpen, setSearchOpen] = useState(false);
  const closeSearch = () => {
    setQuery('');
    setSearchOpen(false);
  };
  const toggleSearch = () => (searchOpen ? closeSearch() : setSearchOpen(true));

  // Android Back with the search open closes the search first (added after useAndroidBack's
  // listener, so it runs first).
  useEffect(() => {
    if (Platform.OS !== 'android' || !searchOpen) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSearch();
      return true;
    });
    return () => subscription.remove();
  }, [searchOpen]);

  const normalizedQuery = normalize(query);
  // Typing: only the matches show (right under the box, no scrolling).
  const searching = normalizedQuery !== '';
  const matches = (...texts: string[]) => texts.some((text) => normalize(text).includes(normalizedQuery));
  const shownFaqs = searching ? FAQS.filter((faq) => matches(faq.question, faq.answer)) : FAQS;
  // The Get help / Share ideas rows count too ("bug", "email", "rate").
  const shownSupport = searching ? SUPPORT_ITEMS.filter((item) => matches(item.title, item.subtitle)) : [];
  const resultCount = shownFaqs.length + shownSupport.length;

  const isOpen = (question: string) =>
    searching ? !closedInSearch.includes(question) : openQuestion === question;
  const toggleQuestion = (question: string) => {
    if (searching) {
      setClosedInSearch((closed) =>
        closed.includes(question) ? closed.filter((item) => item !== question) : [...closed, question],
      );
      return;
    }
    setOpenQuestion((current) => (current === question ? null : question));
  };

  const renderFaqs = (faqs: typeof FAQS) => (
    <View style={styles.list}>
      {faqs.map((faq, index) => (
        <View key={faq.question}>
          {index > 0 ? <View style={styles.divider} /> : null}
          <FaqItem
            question={faq.question}
            answer={faq.answer}
            open={isOpen(faq.question)}
            onToggle={() => toggleQuestion(faq.question)}
            query={searching ? query : ''}
          />
        </View>
      ))}
    </View>
  );
  const deviceLabel = `${Platform.OS === 'ios' ? 'iOS' : Platform.OS === 'android' ? 'Android' : Platform.OS} ${Platform.Version}`;

  /** The phone's email app with `subject` and `lines`, then the app / device / account (so a
   * reply knows which build). To SUPPORT_EMAIL; while that is '' the "To" is left for the user. */
  const openEmail = async (subject: string, lines: string[], withTheme = false) => {
    const footer = [
      '---',
      `App: ${APP_NAME} ${APP_VERSION}`,
      `Device: ${Platform.OS} ${Platform.Version}`,
      user?.email ? `Account: ${user.email}` : '',
      // Report a Problem: a look problem may show in one theme only.
      withTheme ? `Theme: ${scheme === 'dark' ? 'Dark' : 'Light'}` : '',
    ].filter(Boolean);
    const body = [...lines, '', '', ...footer].join('\n');
    const url = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Suno – ${subject}`)}&body=${encodeURIComponent(body)}`;
    try {
      await Linking.openURL(url);
    } catch {
      showToast('No email app found', 'error');
    }
  };

  const openItem = (item: SupportItem) => {
    setSheetItem(item);
    setSheetVisible(true);
  };

  // Send in a sheet: saved on the server (the team reads it there; problems and contact requests
  // are also emailed to the team). Server not reached: the phone's email app instead, so the
  // message is never lost.
  const sendSheet = (values: Record<string, string>, stars: number) => {
    if (!sheetItem) return;
    setSheetVisible(false);
    const item = sheetItem;
    const fields: Record<string, string> = {};
    for (const field of item.sheet.fields) {
      const value = values[field.key]?.trim();
      if (value) fields[field.key] = value;
    }
    sendSupportRequest({
      type: item.id,
      fields,
      rating: item.sheet.rating ? stars : undefined,
      appVersion: APP_VERSION,
      platform: Platform.OS,
      osVersion: String(Platform.Version),
      theme: item.id === 'problem' ? scheme : undefined,
    })
      .then((id) => showToast(`Thanks! We got it (#${id}).`, 'success'))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : '';
        if (isServerNotConnected(message)) sendByEmail(item, values, stars);
        else showToast(message || 'Could not send. Please try again.', 'error');
      });
  };

  // The email fallback: each filled-in field under its label (Rate App: the stars first).
  const sendByEmail = (item: SupportItem, values: Record<string, string>, stars: number) => {
    const lines: string[] = [];
    if (item.sheet.rating) {
      lines.push(`Rating: ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}  (${stars}/5)`, '');
    }
    for (const field of item.sheet.fields) {
      const value = values[field.key];
      if (!value) continue;
      // A pick fits on one line ("What's it about? Playing stories").
      if (field.choices) lines.push(`${field.label} ${value}`, '');
      else lines.push(`${field.label}:`, value, '');
    }
    const subject = item.sheet.rating ? `Rating: ${stars}/5` : item.title;
    void openEmail(subject, lines, item.id === 'problem');
  };

  const contactItem = SUPPORT_ITEMS.find((item) => item.id === 'contact');

  return (
    <SafeAreaView style={styles.container}>
      <Header
        title="Help & Support"
        showBack
        onBack={() => setCurrentScreen('Profile')}
        rightElement={
          <TouchableOpacity
            style={styles.headerIcon}
            onPress={toggleSearch}
            accessibilityRole="button"
            accessibilityState={{ expanded: searchOpen }}
            accessibilityLabel={searchOpen ? 'Close search' : 'Search questions'}>
            <MaterialIcons name={searchOpen ? 'close' : 'search'} size={26} color={colors.textDark} />
          </TouchableOpacity>
        }
      />
      {/* The same search box as Albums / Favorites: questions and answers both count. */}
      {searchOpen && (
        <View style={[styles.searchBox, styles.searchBoxTop]}>
          <MaterialIcons name="search" size={22} color={colors.textMuted} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search questions"
            placeholderTextColor={colors.placeholder}
            selectionColor={colors.primary}
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => Keyboard.dismiss()}
            accessibilityLabel="Search questions"
          />
          {query !== '' && (
            <Pressable
              style={styles.clearButton}
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search">
              <MaterialIcons name="cancel" size={20} color={colors.textMuted} />
            </Pressable>
          )}
        </View>
      )}
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag">
        {/* Search open, nothing typed: suggested searches (as the Sleep timer chips). */}
        {searchOpen && !searching ? (
          <View style={styles.chipRow}>
            {SUGGESTED_SEARCHES.map((word) => (
              <Pressable
                key={word}
                style={({ pressed }) => [styles.chip, pressed && styles.rowPressed]}
                onPress={() => setQuery(word)}
                accessibilityRole="button"
                accessibilityLabel={`Search ${word}`}>
                <Text style={styles.chipText}>{word}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {searching ? (
          resultCount > 0 ? (
            <>
              <Text style={styles.resultCount}>
                {resultCount === 1 ? '1 result' : `${resultCount} results`}
              </Text>
              {shownSupport.length > 0 ? (
                <>
                  <SectionTitle>Get help</SectionTitle>
                  <View style={styles.list}>
                    {shownSupport.map((item, index) => (
                      <View key={item.id}>
                        {index > 0 ? <View style={styles.divider} /> : null}
                        <SupportRow item={item} onPress={() => openItem(item)} query={query} />
                      </View>
                    ))}
                  </View>
                </>
              ) : null}
              {shownFaqs.length > 0 ? (
                <>
                  <SectionTitle>Questions</SectionTitle>
                  {renderFaqs(shownFaqs)}
                </>
              ) : null}
            </>
          ) : (
            // As on Albums / Favorites: a faded "search, no result".
            <View style={styles.empty}>
              <View style={styles.watermark} pointerEvents="none" importantForAccessibility="no-hide-descendants">
                <MaterialIcons name="search-off" size={88} color={colors.textMuted} />
              </View>
              <Text style={styles.emptyTitle}>{`No answers for "${query.trim()}"`}</Text>
              <Text style={styles.emptySub}>Try another word, or ask us directly.</Text>
              {contactItem ? (
                <Pressable
                  onPress={() => openItem(contactItem)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Contact Support">
                  <Text style={styles.noAnswersLink}>Contact Support</Text>
                </Pressable>
              ) : null}
            </View>
          )
        ) : (
          <>
            {/* The top: "How can we help?" as a search bar; a tap opens the search (as 🔍). */}
            {!searchOpen ? (
              <Pressable
                style={({ pressed }) => [styles.searchBox, styles.helpBar, pressed && styles.rowPressed]}
                onPress={() => setSearchOpen(true)}
                accessibilityRole="search"
                accessibilityLabel="How can we help? Search questions">
                <MaterialIcons name="search" size={22} color={colors.textMuted} style={styles.searchIcon} />
                <Text style={styles.helpBarText}>How can we help?</Text>
              </Pressable>
            ) : null}

            {SUPPORT_GROUPS.map(({ group, title }) => (
              <React.Fragment key={group}>
                <SectionTitle>{title}</SectionTitle>
                <View style={styles.list}>
                  {SUPPORT_ITEMS.filter((item) => item.group === group).map((item, index) => (
                    <View key={item.id}>
                      {index > 0 ? <View style={styles.divider} /> : null}
                      <SupportRow item={item} onPress={() => openItem(item)} query="" />
                    </View>
                  ))}
                </View>
              </React.Fragment>
            ))}

            {/* Frequently asked questions, one card per topic. */}
            {FAQ_TOPICS.map(({ topic, title }) => {
              const faqs = FAQS.filter((faq) => topicOf(faq.question) === topic);
              if (faqs.length === 0) return null;
              return (
                <React.Fragment key={topic}>
                  <SectionTitle>{title}</SectionTitle>
                  {renderFaqs(faqs)}
                </React.Fragment>
              );
            })}
          </>
        )}

        {!searching && (
          <>
            <SectionTitle>App info</SectionTitle>
            <View style={styles.list}>
              <DetailRow icon="info-outline" label="Version" value={APP_VERSION} />
              <View style={styles.divider} />
              <DetailRow icon="smartphone" label="Device" value={deviceLabel} />
              {user?.email ? (
                <>
                  <View style={styles.divider} />
                  <DetailRow icon="person-outline" label="Account" value={user.email} />
                </>
              ) : null}
            </View>
          </>
        )}
      </ScrollView>
      <SupportSheetModal
        visible={sheetVisible}
        sheet={sheetItem?.sheet ?? null}
        onClose={() => setSheetVisible(false)}
        onSend={sendSheet}
      />
    </SafeAreaView>
  );
};

export default HelpScreen;

const makeStyles = (colors: ThemeColors) => ({
  container: { flex: 1, backgroundColor: colors.background },
  // The bottom space comes from useContentBottomSpace (follows the mini player).
  content: { paddingHorizontal: 20, paddingTop: 16 },
  list: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
    overflow: 'hidden' as const,
  },
  divider: { height: 1, backgroundColor: colors.borderLight, marginLeft: 52 },
  rowPressed: { opacity: 0.7 },
  questionRow: {
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  question: {
    ...theme.typography.body,
    fontWeight: '600' as const,
    color: colors.textDark,
    marginHorizontal: 14,
    flex: 1,
  },
  answer: {
    ...theme.typography.body,
    color: colors.textMuted,
    paddingLeft: 52,
    paddingRight: 16,
    paddingBottom: 14,
  },
  contactRow: {
    minHeight: 60,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
  },
  contactText: { flex: 1, marginHorizontal: 14 },
  // Same box as Albums / Favorites / Search.
  searchBox: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    marginBottom: 12,
    paddingHorizontal: 14,
    minHeight: 51,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
  },
  // Under the header: lined up with the page content.
  searchBoxTop: { marginHorizontal: 20, marginTop: 8, marginBottom: 0 },
  headerIcon: {
    width: 44,
    height: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  searchIcon: { marginRight: 8 },
  searchInput: { flex: 1, paddingVertical: 13, color: colors.textDark, ...theme.typography.body },
  clearButton: { width: 32, height: 32, alignItems: 'center' as const, justifyContent: 'center' as const },
  // The typed words in results.
  mark: { color: colors.primary, fontWeight: '700' as const },
  // Suggested searches: the Sleep timer chips.
  chipRow: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.cardBg,
  },
  chipText: { ...theme.typography.badge, fontSize: 14, lineHeight: 18, color: colors.textDark },
  resultCount: { ...theme.typography.caption, color: colors.textMuted, marginLeft: 4 },
  // "How can we help?": the search box's look, a tap opens the search.
  helpBar: { marginBottom: 0 },
  helpBarText: { flex: 1, paddingVertical: 13, color: colors.placeholder, ...theme.typography.body },
  // No results: as on Albums / Favorites.
  empty: { alignItems: 'center' as const, paddingTop: 48, paddingHorizontal: 24 },
  watermark: { opacity: 0.25, marginBottom: 12, alignItems: 'center' as const },
  emptyTitle: { ...theme.typography.section, color: colors.textDark, marginBottom: 8, textAlign: 'center' as const },
  emptySub: { ...theme.typography.body, color: colors.textMuted, textAlign: 'center' as const },
  noAnswersText: { ...theme.typography.body, color: colors.textMuted, textAlign: 'center' as const },
  noAnswersLink: { ...theme.typography.section, color: colors.primary, marginTop: 8 },
  contactTitle: { ...theme.typography.body, fontWeight: '600' as const, color: colors.textDark },
  contactEmail: { ...theme.typography.caption, color: colors.textMuted, marginTop: 2 },
});
