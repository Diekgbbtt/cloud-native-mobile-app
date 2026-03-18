import React from 'react';
import { View, Text, ScrollView, Image, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router'; // <-- 1. Imported useRouter
import feedPayload from '@/data/feed.json';

// ==========================================
// TEMPLATE PLACEHOLDERS
// ==========================================
class HeaderTemplate extends React.Component<{ data: any, router: any }> { // <-- 2. Added router to types
  render() {
    let { data, router } = this.props; // <-- 3. Destructure router from props
    return (
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <Text style={styles.mainTitle}>{data.title}</Text>
            {/* 4. Added the onPress event to push to the profile modal */}
            <TouchableOpacity
                style={styles.profileIcon}
                onPress={() => router.push('/profile')}
            >
              <Ionicons name="person" size={18} color="#FFF"/>
            </TouchableOpacity>
          </View>
          <View style={styles.subtitleRow}>
            <Text style={styles.subtitleText}>{data.date}</Text>
            <View style={styles.dot}/>
            <Text style={styles.subtitleText}>{data.subtitle.replace('\n', ' ')}</Text>
          </View>
        </View>
    );
  }
}

class ActionsTemplate extends React.Component<{ data: any }> {
  render() {
    let {data} = this.props;
    return (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{data.sectionTitle}</Text>
          {data.items.map((action: any) => {
            return (
                <BlurView intensity={40} tint="dark" style={styles.glassCard} key={action.id}>
                  <View style={styles.cardHeader}>
                    <Image source={{uri: action.avatar}} style={styles.avatar}/>
                    <View style={styles.cardHeaderText}>
                      <Text style={styles.cardName}>{action.name}</Text>
                      <Text style={styles.cardMessage}>{action.message}</Text>
                      <Text style={styles.cardTime}>{action.time}</Text>
                    </View>
                  </View>
                  <View style={styles.actionButtons}>
                    <TouchableOpacity style={styles.primaryBtn}>
                      <Text style={styles.primaryBtnText}>Accept</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.secondaryBtn}>
                      <Text style={styles.secondaryBtnText}>Decline</Text>
                    </TouchableOpacity>
                  </View>
                </BlurView>
            );
          })}
        </View>
    );
  }
}

class DailyNewsletterTemplate extends React.Component<{ data: any }> {
  render() {
    let {data} = this.props;
    return (
        <View style={styles.section}>
          <Text style={styles.sectionTitleLarge}>{data.sectionTitle.replace('\n', ' ')}</Text>

          <BlurView intensity={30} tint="dark" style={styles.glassCardLarge}>
            <Image source={{uri: data.image}} style={styles.largeImage}/>
            <View style={styles.glassContent}>
              <Text style={styles.articleTitle}>{data.title}</Text>

              <View style={styles.authorRow}>
                {data.authorAvatar && <Image source={{uri: data.authorAvatar}} style={styles.smallAvatar} />}
                <View>
                  <Text style={styles.authorName}>{data.author}</Text>
                  <Text style={styles.cardTime}>{data.time}</Text>
                </View>
              </View>

              <Text style={styles.articleBody}>{data.body}</Text>
            </View>
          </BlurView>
        </View>
    );
  }
}

class EventArchiveTemplate extends React.Component<{ data: any }> {
  render() {
    let {data} = this.props;
    return (
        <View style={styles.section}>
          <Text style={styles.sectionTitleLarge}>{data.sectionTitle}</Text>

          <BlurView intensity={30} tint="dark" style={styles.glassCardLarge}>
            <Image source={{uri: data.image}} style={styles.archiveImage}/>
            <View style={styles.glassContent}>
              <Text style={styles.articleTitle}>{data.title}</Text>
              <Text style={styles.articleBody}>{data.description}</Text>

              <View style={styles.archiveDivider}/>

              <Text style={styles.attendeesLabel}>Attendees</Text>
              <Text style={styles.attendeesText}>{data.attendees}</Text>
            </View>
          </BlurView>
        </View>
    );
  }
}

class FooterTemplate extends React.Component<{ data: any }> {
  render() {
    let {data} = this.props;
    return (
        <Text style={styles.footerText}>{data.text}</Text>
    );
  }
}

// ==========================================
// MAIN FEED SCREEN
// ==========================================
function FeedScreen() {
  const router = useRouter(); // <-- 5. Initialized router here

  const renderBlock = (block: any, index: any) => {
    switch (block.type) {
      case 'header':
        // 6. Passed the router down to the HeaderTemplate
        return <HeaderTemplate key={index} data={block.data} router={router} />;
      case 'actions':
        return <ActionsTemplate key={index} data={block.data}/>;
      case 'newsletter':
        return <DailyNewsletterTemplate key={index} data={block.data}/>;
      case 'archive':
        return <EventArchiveTemplate key={index} data={block.data}/>;
      case 'footer':
        return <FooterTemplate key={index} data={block.data}/>;
      default:
        return null;
    }
  };

  return (
      <View style={styles.container}>
        {/* Background Gradient to make the glass look good */}
        <LinearGradient
            colors={['#0f172a', '#000000']}
            style={StyleSheet.absoluteFillObject}
        />

        <ScrollView
            contentContainerStyle={styles.contentContainer}
            showsVerticalScrollIndicator={false}
        >
          {feedPayload.map((block, index) => renderBlock(block, index))}
        </ScrollView>
      </View>
  );
}

export default FeedScreen;

// ==========================================
// GLOSSY / MODERN STYLES
// ==========================================
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  contentContainer: { paddingHorizontal: 20, paddingTop: 70, paddingBottom: 120 },

  // Header & Typography (Modern, Clean)
  header: { marginBottom: 50 },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  mainTitle: { fontSize: 34, fontWeight: '800', color: '#FFF', letterSpacing: 0.5 },
  profileIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.1)', justifyContent: 'center', alignItems: 'center' },
  subtitleRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  subtitleText: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: '500', textTransform: 'uppercase', letterSpacing: 1 },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.4)', marginHorizontal: 10 },

  // Sections
  section: { marginBottom: 40 },
  sectionTitle: { fontSize: 14, color: 'rgba(255,255,255,0.6)', fontWeight: '600', textTransform: 'uppercase', letterSpacing: 1.2, marginBottom: 15 },
  sectionTitleLarge: { fontSize: 22, color: '#FFF', fontWeight: '700', marginBottom: 20, letterSpacing: 0.5 },

  // Glass Cards
  glassCard: {
    borderRadius: 24,
    padding: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  glassCardLarge: {
    borderRadius: 30,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  glassContent: {
    padding: 24,
  },

  // Action Cards Data
  cardHeader: { flexDirection: 'row', marginBottom: 20, alignItems: 'center' },
  avatar: { width: 48, height: 48, borderRadius: 24, marginRight: 15 },
  cardHeaderText: { flex: 1 },
  cardName: { color: '#FFF', fontSize: 17, fontWeight: '700' },
  cardMessage: { color: 'rgba(255,255,255,0.8)', fontSize: 15, marginTop: 4, lineHeight: 20 },
  cardTime: { color: 'rgba(255,255,255,0.5)', fontSize: 13, marginTop: 4 },

  // Modern Apple-style Buttons
  actionButtons: { flexDirection: 'row', gap: 12 },
    primaryBtn: {
      flex: 1,
      backgroundColor: '#22c55e', // ✅ green
      paddingVertical: 14,
      borderRadius: 16,
      alignItems: 'center'
    },

    primaryBtnText: {
      color: '#fff', // keep white text
      fontWeight: '700',
      fontSize: 15
    },

    secondaryBtn: {
      flex: 1,
      backgroundColor: '#ef4444', // ✅ red
      paddingVertical: 14,
      borderRadius: 16,
      alignItems: 'center'
    },

    secondaryBtnText: {
      color: '#fff',
      fontWeight: '600',
      fontSize: 15
    },

  // Large Card Images
  largeImage: { width: '100%', height: 280 },
  archiveImage: { width: '100%', height: 220 },

  // Articles & Typography
  articleTitle: { fontSize: 24, color: '#FFF', fontWeight: '700', marginBottom: 15, lineHeight: 32, letterSpacing: -0.5 },
  articleBody: { color: 'rgba(255,255,255,0.7)', fontSize: 16, lineHeight: 24, fontWeight: '400' },

  // Authors
  authorRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
  smallAvatar: { width: 36, height: 36, borderRadius: 18, marginRight: 12 },
  authorName: { color: '#FFF', fontSize: 15, fontWeight: '600' },

  // Archives
  archiveDivider: { height: 1, backgroundColor: 'rgba(255,255,255,0.1)', marginVertical: 20 },
  attendeesLabel: { color: 'rgba(255,255,255,0.5)', fontSize: 13, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 8 },
  attendeesText: { color: '#FFF', fontSize: 15, fontWeight: '500', lineHeight: 22 },

  // Footer
  footerText: { color: 'rgba(255,255,255,0.4)', textAlign: 'center', fontSize: 13, marginTop: 20 }
});