import { useCursorList } from '../../hooks/useCursorList';
import { PaginationFooter } from '../../components/PaginationFooter';
import React, { useState, useRef, useLayoutEffect, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { theme, createThemedStyles } from '../../theme';
import { ScreenContainer } from '../../components/ScreenContainer';
import { ChatThreadSkeleton } from '../../components/SkeletonPresets';
import { IconButton } from '../../components/IconButton';
import { Avatar } from '../../components/Avatar';
import { historyPage, markThreadRead, BackendMessage } from '../../services/api';
import { recoverChatMessages } from '../../utils/chatRecovery';
import { getSocket } from '../../services/socket';
import { useApp } from '../../context/AppContext';
import { OffersStackParamList, ServicesStackParamList, MoreStackParamList, ProfileStackParamList } from '../../navigation/types';

type Props = NativeStackScreenProps<
  OffersStackParamList | ServicesStackParamList | MoreStackParamList | ProfileStackParamList,
  'ChatThread'
>;

const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

export const ChatThreadScreen: React.FC<Props> = ({ route, navigation }) => {
  const chatId = route.params?.chatId;
  const otherUserName = route.params?.otherUserName || 'User';
  const otherUserAvatar = route.params?.otherUserAvatar;
  const { t, accessToken, currentUser } = useApp();
  const page = useCursorList<BackendMessage>('/chats/' + chatId + '/messages', accessToken, {}, !!accessToken && !!chatId);
  const setMessages = page.setItems;
  const knownMessages = useRef(page.items);
  knownMessages.current = page.items;
  const messages = [...page.items].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a._id.localeCompare(b._id));
  const initiallyScrolled = useRef(false);
  const [draft, setDraft] = useState('');
  const loading = page.loading;
  const [sendError, setError] = useState<string | null>(null);
  const error = sendError || page.error;
  const [chatUnavailable, setChatUnavailable] = useState(false);
  const listRef = useRef<FlatList>(null);

  // Hide the bottom tab bar while the thread is open so it can't sit between
  // the input row and the keyboard.
  useLayoutEffect(() => {
    const tabNavigator = navigation.getParent();
    tabNavigator?.setOptions({ tabBarStyle: { display: 'none' } });
    return () => tabNavigator?.setOptions({ tabBarStyle: undefined });
  }, [navigation]);

  useEffect(() => {
    initiallyScrolled.current = false;
    setChatUnavailable(false); setError(null);
    if (accessToken && chatId) markThreadRead(accessToken, chatId).catch(() => {});
  }, [accessToken, chatId]);
  useEffect(() => { if (page.errorCode === 'BOOKING_CHAT_UNAVAILABLE') setChatUnavailable(true); }, [page.errorCode]);

  useEffect(() => {
    if (!chatId) return;
    const socket = getSocket();
    if (!socket) return;

    let disposed = false; let joined = false; let recovery: AbortController | undefined;
    const onConnect = () => {
      recovery?.abort(); const controller = new AbortController(); recovery = controller;
      const reconnect = joined;
      // Capture the overlap boundary before joining; fresh broadcasts must not shorten recovery.
      const known = new Set(knownMessages.current.map(message => message._id));
      socket.emit('join_thread', { chatId }, (ack: { ok: boolean; error?: string }) => {
        if (disposed || controller.signal.aborted) return;
        if (!ack?.ok) {
          if (ack?.error === 'BOOKING_CHAT_UNAVAILABLE') setChatUnavailable(true);
          setError('Could not join this conversation. Please reopen it.'); return;
        }
        joined = true;
        if (!reconnect || !accessToken) return;
        void recoverChatMessages<BackendMessage>(known,
          cursor => historyPage<BackendMessage>('/chats/' + chatId + '/messages', accessToken, cursor, controller.signal), controller.signal)
          .then(rows => { if (!disposed && !controller.signal.aborted) {
            setMessages(previous => { const merged = new Map(previous.map(row => [row._id, row])); for (const row of rows) merged.set(row._id, row); return [...merged.values()]; });
            setError(null);
          } })
          .catch(err => { if (!disposed && !controller.signal.aborted) setError(err instanceof Error ? err.message : 'Chat recovery failed. Please reopen it.'); });
      });
    };
    socket.on('connect', onConnect);
    if (socket.connected) onConnect();

    const onNewMessage = (message: BackendMessage) => {
      if (message.chat !== chatId) return;
      setMessages((prev) => (prev.some((m) => m._id === message._id) ? prev : [...prev, message]));
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 50);
      if (message.sender !== currentUser?.id && accessToken) {
        markThreadRead(accessToken, chatId).catch(() => {});
      }
    };

    socket.on('message:new', onNewMessage);
    return () => {
      disposed = true; recovery?.abort(); socket.off('connect', onConnect);
      socket.off('message:new', onNewMessage);
      socket.emit('leave_thread', { chatId });
    };
  }, [chatId, currentUser?.id, accessToken]);

  const send = useCallback(() => {
    const text = draft.trim();
    if (!text || !chatId || chatUnavailable) return;
    setDraft('');
    getSocket()?.emit('send_message', { chatId, text }, (ack: { ok: boolean; error?: string }) => {
      if (!ack?.ok && ack?.error === 'BOOKING_CHAT_UNAVAILABLE') {
        setDraft(text);
        setChatUnavailable(true);
        setError('Chat is no longer available for this booking.');
      } else if (!ack?.ok) {
        setDraft(text);
        setError('Message was not sent. Please try again.');
        // best-effort — the message just won't appear; user can retry
      }
    });
  }, [chatId, chatUnavailable, draft]);

  const renderItem = ({ item }: { item: BackendMessage }) => {
    const isMe = item.sender === currentUser?.id;
    return (
      <View style={[styles.bubbleRow, isMe && styles.bubbleRowMe]}>
        <View style={[styles.bubble, isMe ? styles.bubbleMe : styles.bubbleThem]}>
          <Text style={[styles.bubbleText, isMe && styles.bubbleTextMe]}>{item.text}</Text>
          <Text style={[styles.bubbleTime, isMe && styles.bubbleTimeMe]}>{formatTime(item.createdAt)}</Text>
        </View>
      </View>
    );
  };

  return (
    <ScreenContainer edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <IconButton name="arrow-left" accessibilityLabel={t('back')} onPress={() => navigation.goBack()} />
        <Avatar uri={otherUserAvatar} name={otherUserName} size={38} />
        <Text style={styles.headerName} numberOfLines={1}>
          {otherUserName}
        </Text>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
      >
        <FlatList
          ListHeaderComponent={<PaginationFooter {...page} />}
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          ref={listRef}
          style={styles.messageList}
          data={messages}
          keyExtractor={(item) => item._id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          onContentSizeChange={() => { if (!initiallyScrolled.current && messages.length) { initiallyScrolled.current = true; listRef.current?.scrollToEnd({ animated: false }); } }}
          ListEmptyComponent={
            loading ? (
              <ChatThreadSkeleton />
            ) : error ? (
              <View style={styles.threadState}>
                <MaterialCommunityIcons name="alert-circle-outline" size={42} color={theme.colors.danger} />
                <Text style={styles.threadStateText}>{error}</Text>
              </View>
            ) : null
          }
        />

        {!!error && messages.length > 0 && <Text accessibilityRole="alert" style={styles.threadStateText}>{error}</Text>}
        {!!error && messages.length > 0 && <Text accessibilityRole="alert" style={styles.threadStateText}>{error}</Text>}
        <View style={styles.inputRow}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={t('typeMessage')}
            placeholderTextColor={theme.colors.textMuted}
            style={styles.input}
            multiline
            editable={!chatUnavailable}
          />
          <IconButton
            name="send"
            accessibilityLabel="Send"
            onPress={chatUnavailable ? undefined : send}
            backgroundColor={theme.colors.primary}
            color={theme.colors.textInverse}
            style={chatUnavailable && styles.disabledSend}
          />
        </View>
      </KeyboardAvoidingView>
    </ScreenContainer>
  );
};

const styles = createThemedStyles((c) => ({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    paddingHorizontal: theme.spacing.xs,
    paddingVertical: theme.spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  headerName: {
    ...theme.typography.h3,
    color: c.text,
    flex: 1,
  },
  messageList: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.sm,
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  bubbleRow: {
    flexDirection: 'row',
    marginBottom: theme.spacing.xs,
  },
  bubbleRowMe: {
    justifyContent: 'flex-end',
  },
  bubble: {
    maxWidth: '78%',
    borderRadius: theme.radius.lg,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
  },
  bubbleThem: {
    backgroundColor: c.surfaceAlt,
    borderBottomLeftRadius: 4,
  },
  bubbleMe: {
    backgroundColor: c.primary,
    borderBottomRightRadius: 4,
  },
  bubbleText: {
    ...theme.typography.body,
    color: c.text,
  },
  bubbleTextMe: {
    color: c.textInverse,
  },
  bubbleTime: {
    ...theme.typography.tiny,
    color: c.textMuted,
    marginTop: 2,
    alignSelf: 'flex-end',
  },
  bubbleTimeMe: {
    color: c.primaryLight,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: theme.spacing.xs,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    borderTopWidth: 1,
    borderTopColor: c.divider,
  },
  input: {
    flex: 1,
    ...theme.typography.body,
    color: c.text,
    backgroundColor: c.surfaceAlt,
    borderRadius: theme.radius.lg,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
    maxHeight: 100,
    minHeight: theme.MIN_TAP_TARGET,
  },
  disabledSend: {
    opacity: 0.45,
  },
  threadState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: theme.spacing.xxxl,
    gap: theme.spacing.sm,
  },
  threadStateText: {
    ...theme.typography.body,
    color: c.textMuted,
    textAlign: 'center',
  },
}));
