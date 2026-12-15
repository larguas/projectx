/**
 * Feuille « Conversations » du Coach IA : liste des fils (le plus récent
 * d'abord), « Nouvelle conversation », sélection et suppression par ligne.
 *
 * Remplace les puces horizontales de l'ancienne version : dans un chatbot,
 * le sélecteur de conversation vit dans une feuille, pas dans le fil.
 */

import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import type { Conversation } from './coachAiApi';

export interface ConversationSheetProps {
  visible: boolean;
  conversations: readonly Conversation[];
  selectedId: string | null;
  /** Mode « nouveau chat » en cours (aucune conversation sélectionnée). */
  newChat: boolean;
  onSelect: (conversationId: string) => void;
  onNewChat: () => void;
  /** Demande de suppression (la confirmation vit dans l'écran). */
  onRequestDelete: (conversationId: string) => void;
  onClose: () => void;
}

export function ConversationSheet({
  visible,
  conversations,
  selectedId,
  newChat,
  onSelect,
  onNewChat,
  onRequestDelete,
  onClose,
}: ConversationSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        style={[styles.backdrop, { backgroundColor: colors.overlay }]}
        onPress={onClose}
        accessibilityLabel={t('common.cancel')}
      />
      <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.foreground }]}>
            {t('settings.coachAi.conversations.title')}
          </Text>
          <Pressable
            onPress={onClose}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={t('common.cancel')}
          >
            <Ionicons name="close" size={20} color={colors.mutedForeground} />
          </Pressable>
        </View>

        <Pressable
          onPress={onNewChat}
          accessibilityRole="button"
          style={[styles.newRow, { borderColor: colors.border }]}
        >
          <Ionicons name="add-circle-outline" size={20} color={colors.volt} />
          <Text style={[styles.newText, { color: newChat ? colors.volt : colors.foreground }]}>
            {t('settings.coachAi.conversations.new')}
          </Text>
        </Pressable>

        <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
          {conversations.map((conversation) => {
            const selected = !newChat && conversation.id === selectedId;
            return (
              <View
                key={conversation.id}
                style={[
                  styles.row,
                  { borderColor: selected ? colors.volt : colors.border },
                ]}
              >
                <Pressable
                  onPress={() => onSelect(conversation.id)}
                  accessibilityRole="button"
                  style={styles.rowMain}
                >
                  <Ionicons
                    name={selected ? 'chatbubble-ellipses' : 'chatbubble-outline'}
                    size={18}
                    color={selected ? colors.volt : colors.mutedForeground}
                  />
                  <Text
                    style={[styles.rowTitle, { color: selected ? colors.foreground : colors.mutedForeground }]}
                    numberOfLines={1}
                  >
                    {conversation.title || conversation.id.slice(0, 8)}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => onRequestDelete(conversation.id)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={t('settings.coachAi.conversations.delete')}
                >
                  <Ionicons name="trash-outline" size={17} color={colors.destructive} />
                </Pressable>
              </View>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
    maxHeight: '70%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  title: {
    ...typography.heading,
  },
  newRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.sm,
  },
  newText: {
    ...typography.callout,
    fontWeight: '600',
  },
  list: {
    flexGrow: 0,
  },
  listContent: {
    gap: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingRight: spacing.md,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingLeft: spacing.md,
  },
  rowTitle: {
    ...typography.callout,
    flex: 1,
  },
});