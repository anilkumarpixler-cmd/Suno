import { useContentBottomSpace } from '@/hooks/useContentBottomSpace';
import React, { useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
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
import { DetailRow } from './AccountPage';
import { SectionTitle } from './ProfilePage';

type SupportItem = {
  id: string;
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
          choices: ['Playing stories', 'Family voices', 'Create story', 'Login & account', 'Widget', 'Other'],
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
    id: 'rate',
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
    id: 'story',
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

/** One question: tap to show or hide its answer (the page keeps one open at a time). */
const FaqItem: React.FC<{ question: string; answer: string; open: boolean; onToggle: () => void }> = ({
  question,
  answer,
  open,
  onToggle,
}) => {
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
        <Text style={styles.question}>{question}</Text>
        <MaterialIcons name={open ? 'expand-less' : 'expand-more'} size={24} color={colors.textMuted} />
      </Pressable>
      {open ? <Text style={styles.answer}>{answer}</Text> : null}
    </View>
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
  const [query, setQuery] = useState('');
  const normalizedQuery = normalize(query);
  const shownFaqs = normalizedQuery
    ? FAQS.filter(
        (faq) =>
          normalize(faq.question).includes(normalizedQuery) || normalize(faq.answer).includes(normalizedQuery),
      )
    : FAQS;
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

  // Send in a sheet: the email gets each filled-in field under its label (Rate App: the stars first).
  const sendSheet = (values: Record<string, string>, stars: number) => {
    if (!sheetItem) return;
    setSheetVisible(false);
    const lines: string[] = [];
    if (sheetItem.sheet.rating) {
      lines.push(`Rating: ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}  (${stars}/5)`, '');
    }
    for (const field of sheetItem.sheet.fields) {
      const value = values[field.key];
      if (!value) continue;
      // A pick fits on one line ("What's it about? Playing stories").
      if (field.choices) lines.push(`${field.label} ${value}`, '');
      else lines.push(`${field.label}:`, value, '');
    }
    const subject = sheetItem.sheet.rating ? `Rating: ${stars}/5` : sheetItem.title;
    void openEmail(subject, lines, sheetItem.id === 'problem');
  };

  const contactItem = SUPPORT_ITEMS.find((item) => item.id === 'contact');

  return (
    <SafeAreaView style={styles.container}>
      <Header title="Help & Support" showBack onBack={() => setCurrentScreen('Profile')} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag">
        {SUPPORT_GROUPS.map(({ group, title }) => (
          <React.Fragment key={group}>
            <SectionTitle>{title}</SectionTitle>
            <View style={styles.list}>
              {SUPPORT_ITEMS.filter((item) => item.group === group).map((item, index) => (
                <View key={item.id}>
                  {index > 0 ? <View style={styles.divider} /> : null}
                  <Pressable
                    style={({ pressed }) => [styles.contactRow, pressed && styles.rowPressed]}
                    onPress={() => openItem(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.title}, ${item.subtitle}`}>
                    <MaterialIcons name={item.icon} size={22} color={colors.primary} />
                    <View style={styles.contactText}>
                      <Text style={styles.contactTitle}>{item.title}</Text>
                      <Text style={styles.contactEmail} numberOfLines={1}>
                        {item.subtitle}
                      </Text>
                    </View>
                    <MaterialIcons name="chevron-right" size={24} color={colors.textMuted} />
                  </Pressable>
                </View>
              ))}
            </View>
          </React.Fragment>
        ))}

        <SectionTitle>Frequently asked questions</SectionTitle>
        {/* The same search box as Albums / Favorites: questions and answers both count. */}
        <View style={styles.searchBox}>
          <MaterialIcons name="search" size={22} color={colors.textMuted} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search questions"
            placeholderTextColor={colors.placeholder}
            selectionColor={colors.primary}
            autoCorrect={false}
            returnKeyType="search"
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
        {shownFaqs.length > 0 ? (
          <View style={styles.list}>
            {shownFaqs.map((faq, index) => (
              <View key={faq.question}>
                {index > 0 ? <View style={styles.divider} /> : null}
                <FaqItem
                  question={faq.question}
                  answer={faq.answer}
                  open={openQuestion === faq.question}
                  onToggle={() =>
                    setOpenQuestion((current) => (current === faq.question ? null : faq.question))
                  }
                />
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.noAnswers}>
            <Text style={styles.noAnswersText}>{`No answers for "${query.trim()}"`}</Text>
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
        )}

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
  searchIcon: { marginRight: 8 },
  searchInput: { flex: 1, paddingVertical: 13, color: colors.textDark, ...theme.typography.body },
  clearButton: { width: 32, height: 32, alignItems: 'center' as const, justifyContent: 'center' as const },
  noAnswers: { alignItems: 'center' as const, paddingVertical: 16 },
  noAnswersText: { ...theme.typography.body, color: colors.textMuted, textAlign: 'center' as const },
  noAnswersLink: { ...theme.typography.section, color: colors.primary, marginTop: 8 },
  contactTitle: { ...theme.typography.body, fontWeight: '600' as const, color: colors.textDark },
  contactEmail: { ...theme.typography.caption, color: colors.textMuted, marginTop: 2 },
});
