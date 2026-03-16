import React, { useState } from 'react';
import { View, Text, ScrollView, Image, StyleSheet, TouchableOpacity, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';

// IMPORT JSON PAYLOAD
import chatsPayload from '@/data/chats.json';

export default function Chats() {
    // State to handle navigation between List and Detail view
    const [activeChatId, setActiveChatId] = useState<string | null>(null);

    // ==========================================
    // VIEW 1: CHAT LIST
    // ==========================================
    if (!activeChatId) {
        return (
            <View style={styles.container}>
                <LinearGradient colors={['#0f172a', '#000000']} style={StyleSheet.absoluteFillObject} />

                <ScrollView contentContainerStyle={styles.listScrollContent}>
                    {/* Header */}
                    <View style={styles.header}>
                        <Text style={styles.mainTitle}>{chatsPayload.header.title}</Text>
                        <Text style={styles.subtitleText}>{chatsPayload.header.subtitle}</Text>
                    </View>

                    {/* Chat Rows */}
                    {chatsPayload.chatList.map((chat) => (
                        <TouchableOpacity
                            key={chat.id}
                            style={styles.chatRow}
                            // Set the active chat to trigger the detail view
                            onPress={() => setActiveChatId(chat.id)}
                        >
                            <View style={styles.chatImageContainer}>
                                <Image source={{ uri: chat.image }} style={styles.chatImage} />
                                {chat.unread > 0 && (
                                    <View style={styles.unreadBadge}>
                                        <Text style={styles.unreadText}>{chat.unread}</Text>
                                    </View>
                                )}
                            </View>

                            <View style={styles.chatRowContent}>
                                <View style={styles.chatRowHeader}>
                                    <Text style={styles.chatTitle} numberOfLines={1}>{chat.title}</Text>
                                    <Text style={styles.chatTime}>{chat.time}</Text>
                                </View>

                                <View style={styles.membersRow}>
                                    <Ionicons name="people-outline" size={14} color="#888" />
                                    <Text style={styles.membersText}>{chat.members} people</Text>
                                </View>

                                <Text style={styles.latestMessage} numberOfLines={1}>
                                    <Text style={{ color: '#FFF', fontWeight: '600' }}>{chat.latestSender}: </Text>
                                    {chat.latestMessage}
                                </Text>
                            </View>
                        </TouchableOpacity>
                    ))}
                </ScrollView>
            </View>
        );
    }

    // ==========================================
    // VIEW 2: CHAT THREAD (DETAIL)
    // ==========================================

    // Safety check: fall back to an empty object if the chat ID isn't in our mock details yet
    const chatDetails = (chatsPayload.chatDetails as any)[activeChatId];

    return (
        <View style={styles.container}>
            <LinearGradient colors={['#0f172a', '#000000']} style={StyleSheet.absoluteFillObject} />

            <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0} // Adjust based on your tab bar height
            >
                {/* Thread Header */}
                <View style={styles.threadHeader}>
                    <TouchableOpacity style={styles.backButton} onPress={() => setActiveChatId(null)}>
                        <Ionicons name="arrow-back" size={24} color="#FFF" />
                    </TouchableOpacity>
                    <View style={styles.threadHeaderInfo}>
                        <Text style={styles.threadTitle}>{chatDetails?.title || "Chat"}</Text>
                        <Text style={styles.threadSubtitle}>{chatDetails?.status || "Active"}</Text>
                    </View>
                </View>

                <View style={styles.encryptionBadge}>
                    <Ionicons name="lock-closed-outline" size={12} color="#888" />
                    <Text style={styles.encryptionText}>End-to-end encrypted</Text>
                </View>

                <ScrollView contentContainerStyle={styles.threadScrollContent} showsVerticalScrollIndicator={false}>

                    {/* Event Info Card (Glassmorphic) */}
                    {chatDetails?.eventInfo && (
                        <BlurView intensity={20} tint="dark" style={styles.eventInfoCard}>
                            <View style={styles.eventInfoTop}>
                                <Image source={{ uri: chatDetails.eventInfo.image }} style={styles.eventInfoImage} />
                                <View style={styles.eventInfoDetails}>
                                    <View style={styles.infoRow}>
                                        <Ionicons name="location-outline" size={16} color="#aaa" />
                                        <Text style={styles.infoText}>{chatDetails.eventInfo.location}</Text>
                                    </View>
                                    <View style={styles.infoRow}>
                                        <Ionicons name="time-outline" size={16} color="#aaa" />
                                        <Text style={styles.infoText}>{chatDetails.eventInfo.time}</Text>
                                    </View>
                                    <View style={styles.infoRow}>
                                        <Ionicons name="people-outline" size={16} color="#aaa" />
                                        <Text style={styles.infoText}>{chatDetails.eventInfo.going} going</Text>
                                    </View>
                                </View>
                            </View>
                            <TouchableOpacity style={styles.rsvpButton}>
                                <Ionicons name="checkmark" size={16} color="#FFF" style={{marginRight: 6}} />
                                <Text style={styles.rsvpButtonText}>{chatDetails.eventInfo.rsvpStatus}</Text>
                            </TouchableOpacity>
                        </BlurView>
                    )}

                    {/* Messages */}
                    {chatDetails?.messages?.map((msg: any) => {
                        if (msg.type === 'system') {
                            return (
                                <View key={msg.id} style={styles.systemMessageContainer}>
                                    <Text style={styles.systemMessageSender}>system <Text style={styles.msgTime}>{msg.time}</Text></Text>
                                    <BlurView intensity={15} tint="dark" style={styles.systemBubble}>
                                        <Text style={styles.systemMessageText}>{msg.text}</Text>
                                    </BlurView>
                                </View>
                            );
                        }

                        return (
                            <View key={msg.id} style={styles.messageRow}>
                                <Image source={{ uri: msg.avatar }} style={styles.msgAvatar} />
                                <View style={styles.msgContent}>
                                    <View style={styles.msgHeader}>
                                        <Text style={styles.msgSenderName}>{msg.sender}</Text>
                                        <Text style={styles.msgTime}>{msg.time}</Text>
                                    </View>
                                    <BlurView intensity={25} tint="dark" style={styles.userBubble}>
                                        <Text style={styles.msgText}>{msg.text}</Text>
                                    </BlurView>
                                </View>
                            </View>
                        );
                    })}
                </ScrollView>

                {/* Glassy Input Bar */}
                <BlurView intensity={40} tint="dark" style={styles.inputContainer}>
                    <View style={styles.inputWrapper}>
                        <TextInput
                            style={styles.textInput}
                            placeholder="Type a message..."
                            placeholderTextColor="rgba(255,255,255,0.4)"
                        />
                        <TouchableOpacity style={styles.sendButton}>
                            <Ionicons name="send" size={18} color="#000" style={{marginLeft: 2}} />
                        </TouchableOpacity>
                    </View>
                </BlurView>
            </KeyboardAvoidingView>
        </View>
    );
}

// ==========================================
// STYLES
// ==========================================
const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#000' },

    // --- LIST VIEW STYLES ---
    listScrollContent: { paddingTop: 60, paddingHorizontal: 20, paddingBottom: 120 },
    header: { marginBottom: 30 },
    mainTitle: { fontSize: 34, fontWeight: '800', color: '#FFF' },
    subtitleText: { color: 'rgba(255,255,255,0.6)', fontSize: 14, marginTop: 4 },

    chatRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 25 },
    chatImageContainer: { position: 'relative', marginRight: 15 },
    chatImage: { width: 60, height: 60, borderRadius: 16 },
    unreadBadge: { position: 'absolute', top: -6, right: -6, backgroundColor: '#FFF', width: 20, height: 20, borderRadius: 10, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: '#000' },
    unreadText: { color: '#000', fontSize: 11, fontWeight: 'bold' },

    chatRowContent: { flex: 1 },
    chatRowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
    chatTitle: { color: '#FFF', fontSize: 17, fontWeight: '600', flex: 1, paddingRight: 10 },
    chatTime: { color: 'rgba(255,255,255,0.4)', fontSize: 12 },
    membersRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
    membersText: { color: '#888', fontSize: 13, marginLeft: 4 },
    latestMessage: { color: 'rgba(255,255,255,0.6)', fontSize: 14 },

    // --- THREAD DETAIL STYLES ---
    threadScrollContent: { paddingHorizontal: 20, paddingBottom: 40 },
    threadHeader: { flexDirection: 'row', alignItems: 'center', paddingTop: 60, paddingHorizontal: 20, paddingBottom: 10 },
    backButton: { marginRight: 15, padding: 5 },
    threadHeaderInfo: { flex: 1 },
    threadTitle: { color: '#FFF', fontSize: 18, fontWeight: '700' },
    threadSubtitle: { color: 'rgba(255,255,255,0.5)', fontSize: 13, marginTop: 2 },

    encryptionBadge: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
    encryptionText: { color: '#888', fontSize: 12, marginLeft: 6 },

    // Event Info Card
    eventInfoCard: { borderRadius: 20, overflow: 'hidden', padding: 15, marginBottom: 30, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
    eventInfoTop: { flexDirection: 'row', marginBottom: 15 },
    eventInfoImage: { width: 70, height: 70, borderRadius: 12, marginRight: 15 },
    eventInfoDetails: { flex: 1, justifyContent: 'space-between' },
    infoRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
    infoText: { color: '#FFF', fontSize: 13, marginLeft: 6, flex: 1 },
    rsvpButton: { backgroundColor: 'rgba(255,255,255,0.1)', flexDirection: 'row', paddingVertical: 12, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
    rsvpButtonText: { color: '#FFF', fontWeight: '600', fontSize: 14 },

    // Messages
    messageRow: { flexDirection: 'row', marginBottom: 20 },
    msgAvatar: { width: 36, height: 36, borderRadius: 18, marginRight: 12 },
    msgContent: { flex: 1 },
    msgHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
    msgSenderName: { color: '#FFF', fontSize: 14, fontWeight: '600', marginRight: 8 },
    msgTime: { color: 'rgba(255,255,255,0.4)', fontSize: 11 },
    userBubble: { alignSelf: 'flex-start', paddingHorizontal: 16, paddingVertical: 12, borderRadius: 18, borderTopLeftRadius: 4, overflow: 'hidden' },
    msgText: { color: '#FFF', fontSize: 15, lineHeight: 22 },

    // System Message
    systemMessageContainer: { alignItems: 'flex-start', marginLeft: 48, marginBottom: 20 },
    systemMessageSender: { color: '#FFF', fontSize: 13, fontWeight: '600', marginBottom: 6 },
    systemBubble: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 16, borderTopLeftRadius: 4, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.05)' },
    systemMessageText: { color: 'rgba(255,255,255,0.7)', fontSize: 14 },

    // Input Bar
    inputContainer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 110, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.05)' },
    inputWrapper: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 24, paddingLeft: 16, paddingRight: 6, paddingVertical: 6 },
    textInput: { flex: 1, color: '#FFF', fontSize: 15, paddingVertical: 10 },
    sendButton: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.4)', justifyContent: 'center', alignItems: 'center' }
});