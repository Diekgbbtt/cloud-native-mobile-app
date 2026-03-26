import React, { useState } from 'react';
import { View, Text, ScrollView, Image, StyleSheet, TouchableOpacity, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router'; // <-- IMPORT ROUTER

// IMPORT JSON PAYLOAD
import chatsPayload from '@/data/chats.json';

// ==========================================
// BUBBLE ELECTRIC BRAND PALETTE
// ==========================================
const COLORS = {
    background: '#000000',
    cardDark: '#111111',       
    purple: '#8B2CFF',         
    white: '#FFFFFF',
    greyText: '#444444', 
    lightText: '#A0A0A0',
    borderColor: '#333333', 
    red: '#E53935'
};

export default function Chats() {
    const router = useRouter(); // <-- INITIALIZE ROUTER
    
    // State to handle navigation between List and Detail view
    const [activeChatId, setActiveChatId] = useState<string | null>(null);

    // ==========================================
    // VIEW 1: CHAT LIST
    // ==========================================
    if (!activeChatId) {
        return (
            <View style={styles.container}>
                <ScrollView contentContainerStyle={styles.listScrollContent}>
                    
                    {/* NEW: MAIN BACK BUTTON */}
                    <TouchableOpacity onPress={() => router.back()} style={styles.listBackButton}>
                        <Ionicons name="arrow-back" size={32} color={COLORS.white} />
                    </TouchableOpacity>

                    {/* Massive Header */}
                    <View style={styles.header}>
                        <Text style={styles.mainTitle}>{chatsPayload.header.title}</Text>
                        <Text style={styles.subtitleText}>{chatsPayload.header.subtitle}</Text>
                    </View>

                    {/* Chat Rows */}
                    {chatsPayload.chatList.map((chat) => (
                        <TouchableOpacity
                            key={chat.id}
                            style={styles.chatRow}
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
                                    <View style={styles.pillMini}>
                                        <Text style={styles.membersText}>{chat.members} MEMBERS</Text>
                                    </View>
                                </View>

                                <Text style={styles.latestMessage} numberOfLines={1}>
                                    <Text style={styles.latestSender}>{chat.latestSender}: </Text>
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
    const chatDetails = (chatsPayload.chatDetails as any)[activeChatId];

    return (
        <View style={styles.container}>
            <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0} 
            >
                {/* Thread Header */}
                <View style={styles.threadHeader}>
                    {/* Back Button to return to Chat List */}
                    <TouchableOpacity style={styles.backButton} onPress={() => setActiveChatId(null)}>
                        <Ionicons name="arrow-back" size={28} color={COLORS.white} />
                    </TouchableOpacity>
                    <View style={styles.threadHeaderInfo}>
                        <Text style={styles.threadTitle}>{chatDetails?.title || "CHAT"}</Text>
                        <Text style={styles.threadSubtitle}>{chatDetails?.status || "ACTIVE"}</Text>
                    </View>
                    <TouchableOpacity style={styles.menuButton}>
                        <Ionicons name="ellipsis-vertical" size={24} color={COLORS.white} />
                    </TouchableOpacity>
                </View>

                {/* Brutalist Encryption Badge */}
                <View style={styles.encryptionContainer}>
                    <View style={styles.encryptionBadge}>
                        <Ionicons name="lock-closed" size={12} color={COLORS.purple} />
                        <Text style={styles.encryptionText}>E2E ENCRYPTED</Text>
                    </View>
                </View>

                <ScrollView contentContainerStyle={styles.threadScrollContent} showsVerticalScrollIndicator={false}>

                    {/* Event Info Card (Brutalist) */}
                    {chatDetails?.eventInfo && (
                        <View style={styles.eventInfoCard}>
                            <View style={styles.eventInfoTop}>
                                <Image source={{ uri: chatDetails.eventInfo.image }} style={styles.eventInfoImage} />
                                <View style={styles.eventInfoDetails}>
                                    <View style={styles.infoRow}>
                                        <Ionicons name="location" size={16} color={COLORS.lightText} />
                                        <Text style={styles.infoText}>{chatDetails.eventInfo.location}</Text>
                                    </View>
                                    <View style={styles.infoRow}>
                                        <Ionicons name="time" size={16} color={COLORS.lightText} />
                                        <Text style={styles.infoText}>{chatDetails.eventInfo.time}</Text>
                                    </View>
                                    <View style={styles.infoRow}>
                                        <Ionicons name="people" size={16} color={COLORS.lightText} />
                                        <Text style={styles.infoText}>{chatDetails.eventInfo.going} GOING</Text>
                                    </View>
                                </View>
                            </View>
                            <TouchableOpacity style={styles.rsvpButton}>
                                <Text style={styles.rsvpButtonText}>{chatDetails.eventInfo.rsvpStatus}</Text>
                            </TouchableOpacity>
                        </View>
                    )}

                    {/* Messages */}
                    {chatDetails?.messages?.map((msg: any) => {
                        if (msg.type === 'system') {
                            return (
                                <View key={msg.id} style={styles.systemMessageContainer}>
                                    <Text style={styles.systemMessageSender}>SYSTEM // <Text style={styles.msgTime}>{msg.time}</Text></Text>
                                    <View style={styles.systemBubble}>
                                        <Text style={styles.systemMessageText}>{msg.text}</Text>
                                    </View>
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
                                    <View style={styles.userBubble}>
                                        <Text style={styles.msgText}>{msg.text}</Text>
                                    </View>
                                </View>
                            </View>
                        );
                    })}
                </ScrollView>

                {/* Solid Input Bar */}
                <View style={styles.inputContainer}>
                    <View style={styles.inputWrapper}>
                        <TextInput
                            style={styles.textInput}
                            placeholder="TRANSMIT MESSAGE..."
                            placeholderTextColor={COLORS.greyText}
                        />
                        <TouchableOpacity style={styles.sendButton}>
                            <Ionicons name="arrow-up" size={20} color={COLORS.white} style={{marginLeft: 1}} />
                        </TouchableOpacity>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </View>
    );
}

// ==========================================
// BOLD & ROUNDED STYLES
// ==========================================
const styles = StyleSheet.create({
    container: { 
        flex: 1, 
        backgroundColor: COLORS.background 
    },

    // --- LIST VIEW STYLES ---
    listScrollContent: { 
        paddingTop: Platform.OS === 'ios' ? 60 : 40, // Increased top padding
        paddingHorizontal: 16, 
        paddingBottom: 120 
    },
    listBackButton: {
        marginBottom: 20,
        alignSelf: 'flex-start'
    },
    header: { 
        marginBottom: 35 
    },
    mainTitle: { 
        fontSize: 42, 
        fontWeight: '900', 
        color: COLORS.white,
        letterSpacing: -1.5,
        textTransform: 'uppercase'
    },
    subtitleText: { 
        color: COLORS.purple, 
        fontSize: 13, 
        fontWeight: '900',
        marginTop: 4,
        letterSpacing: 2,
        textTransform: 'uppercase'
    },

    chatRow: { 
        flexDirection: 'row', 
        alignItems: 'center', 
        marginBottom: 30 
    },
    chatImageContainer: { 
        position: 'relative', 
        marginRight: 15 
    },
    chatImage: { 
        width: 64, 
        height: 64, 
        borderRadius: 20, // Squircle!
        borderWidth: 2,
        borderColor: COLORS.borderColor
    },
    unreadBadge: { 
        position: 'absolute', 
        top: -6, 
        right: -6, 
        backgroundColor: COLORS.purple, 
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 12, 
        justifyContent: 'center', 
        alignItems: 'center', 
        borderWidth: 2, 
        borderColor: COLORS.background 
    },
    unreadText: { 
        color: COLORS.white, 
        fontSize: 11, 
        fontWeight: '900' 
    },

    chatRowContent: { 
        flex: 1 
    },
    chatRowHeader: { 
        flexDirection: 'row', 
        justifyContent: 'space-between', 
        alignItems: 'center', 
        marginBottom: 4 
    },
    chatTitle: { 
        color: COLORS.white, 
        fontSize: 18, 
        fontWeight: '900', 
        flex: 1, 
        paddingRight: 10,
        textTransform: 'uppercase',
        letterSpacing: -0.5
    },
    chatTime: { 
        color: COLORS.lightText, 
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 1
    },
    membersRow: { 
        flexDirection: 'row', 
        alignItems: 'center', 
        marginBottom: 8 
    },
    pillMini: {
        borderWidth: 1,
        borderColor: COLORS.borderColor,
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 10
    },
    membersText: { 
        color: COLORS.lightText, 
        fontSize: 10, 
        fontWeight: '800',
        letterSpacing: 1
    },
    latestMessage: { 
        color: COLORS.lightText, 
        fontSize: 14,
        fontWeight: '600'
    },
    latestSender: { 
        color: COLORS.white, 
        fontWeight: '900',
        textTransform: 'uppercase'
    },

    // --- THREAD DETAIL STYLES ---
    threadScrollContent: { 
        paddingHorizontal: 16, 
        paddingBottom: 40 
    },
    threadHeader: { 
        flexDirection: 'row', 
        alignItems: 'center', 
        paddingTop: 50, 
        paddingHorizontal: 16, 
        paddingBottom: 20,
        borderBottomWidth: 2,
        borderBottomColor: COLORS.borderColor
    },
    backButton: { 
        marginRight: 15, 
        padding: 5 
    },
    threadHeaderInfo: { 
        flex: 1 
    },
    threadTitle: { 
        color: COLORS.white, 
        fontSize: 22, 
        fontWeight: '900',
        textTransform: 'uppercase',
        letterSpacing: -0.5
    },
    threadSubtitle: { 
        color: COLORS.purple, 
        fontSize: 11, 
        fontWeight: '900',
        marginTop: 2,
        letterSpacing: 2
    },
    menuButton: {
        padding: 5
    },

    encryptionContainer: {
        alignItems: 'center',
        marginVertical: 20
    },
    encryptionBadge: { 
        flexDirection: 'row', 
        justifyContent: 'center', 
        alignItems: 'center', 
        borderWidth: 1,
        borderColor: COLORS.purple,
        backgroundColor: 'rgba(139, 44, 255, 0.1)',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 16
    },
    encryptionText: { 
        color: COLORS.purple, 
        fontSize: 10, 
        fontWeight: '900',
        marginLeft: 6,
        letterSpacing: 1 
    },

    // Event Info Card (Brutalist)
    eventInfoCard: { 
        borderRadius: 30, 
        overflow: 'hidden', 
        padding: 20, 
        marginBottom: 30, 
        borderWidth: 2, 
        borderColor: COLORS.borderColor,
        backgroundColor: COLORS.cardDark
    },
    eventInfoTop: { 
        flexDirection: 'row', 
        marginBottom: 20 
    },
    eventInfoImage: { 
        width: 80, 
        height: 80, 
        borderRadius: 20, 
        marginRight: 15,
        borderWidth: 2,
        borderColor: COLORS.borderColor 
    },
    eventInfoDetails: { 
        flex: 1, 
        justifyContent: 'space-between' 
    },
    infoRow: { 
        flexDirection: 'row', 
        alignItems: 'center', 
        marginBottom: 6 
    },
    infoText: { 
        color: COLORS.white, 
        fontSize: 12, 
        fontWeight: '800',
        marginLeft: 8, 
        flex: 1,
        textTransform: 'uppercase',
        letterSpacing: 0.5
    },
    rsvpButton: { 
        backgroundColor: COLORS.purple, 
        flexDirection: 'row', 
        paddingVertical: 14, 
        borderRadius: 20, 
        justifyContent: 'center', 
        alignItems: 'center' 
    },
    rsvpButtonText: { 
        color: COLORS.white, 
        fontWeight: '900', 
        fontSize: 13,
        letterSpacing: 2,
        textTransform: 'uppercase'
    },

    // Messages
    messageRow: { 
        flexDirection: 'row', 
        marginBottom: 25 
    },
    msgAvatar: { 
        width: 40, 
        height: 40, 
        borderRadius: 12, // Squircle!
        marginRight: 12,
        borderWidth: 2,
        borderColor: COLORS.borderColor 
    },
    msgContent: { 
        flex: 1 
    },
    msgHeader: { 
        flexDirection: 'row', 
        alignItems: 'center', 
        marginBottom: 6 
    },
    msgSenderName: { 
        color: COLORS.white, 
        fontSize: 14, 
        fontWeight: '900', 
        marginRight: 8,
        textTransform: 'uppercase'
    },
    msgTime: { 
        color: COLORS.lightText, 
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 1
    },
    userBubble: { 
        alignSelf: 'flex-start', 
        paddingHorizontal: 16, 
        paddingVertical: 12, 
        borderRadius: 24, 
        borderTopLeftRadius: 4, // Sharp corner pointing to the user
        borderWidth: 2,
        borderColor: COLORS.borderColor,
        backgroundColor: COLORS.cardDark 
    },
    msgText: { 
        color: COLORS.white, 
        fontSize: 15, 
        lineHeight: 22,
        fontWeight: '500'
    },

    // System Message
    systemMessageContainer: { 
        alignItems: 'flex-start', 
        marginLeft: 52, 
        marginBottom: 25 
    },
    systemMessageSender: { 
        color: COLORS.purple, 
        fontSize: 11, 
        fontWeight: '900', 
        marginBottom: 6,
        letterSpacing: 1
    },
    systemBubble: { 
        paddingHorizontal: 16, 
        paddingVertical: 12, 
        borderRadius: 20, 
        borderTopLeftRadius: 4, 
        borderWidth: 1,
        borderColor: COLORS.purple,
        backgroundColor: 'rgba(139, 44, 255, 0.1)' 
    },
    systemMessageText: { 
        color: COLORS.white, 
        fontSize: 14,
        fontWeight: '600'
    },

    // Input Bar
    inputContainer: { 
        paddingHorizontal: 16, 
        paddingTop: 15, 
        paddingBottom: Platform.OS === 'ios' ? 40 : 20, 
        borderTopWidth: 2, 
        borderTopColor: COLORS.borderColor,
        backgroundColor: COLORS.background 
    },
    inputWrapper: { 
        flexDirection: 'row', 
        alignItems: 'center', 
        backgroundColor: COLORS.cardDark, 
        borderRadius: 30, 
        paddingLeft: 20, 
        paddingRight: 8, 
        paddingVertical: 8,
        borderWidth: 2,
        borderColor: COLORS.borderColor
    },
    textInput: { 
        flex: 1, 
        color: COLORS.white, 
        fontSize: 14, 
        paddingVertical: 10,
        fontWeight: '600'
    },
    sendButton: { 
        width: 40, 
        height: 40, 
        borderRadius: 20, 
        backgroundColor: COLORS.purple, 
        justifyContent: 'center', 
        alignItems: 'center' 
    }
});