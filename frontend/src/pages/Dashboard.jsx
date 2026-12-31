// src/pages/Dashboard.jsx - Complete redesigned version (with user passed to CenterBlock)

import React, { useEffect, useLayoutEffect, useMemo, useState, useCallback, useRef, useTransition } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import DashboardNavbar from "../components/DashboardNavbar";
import LeftBlock from "../components/LeftBlock";
import CenterBlock from "../components/CenterBlock";
import DiscoveryGrid from "../components/DiscoveryGrid";
import RightBlock from "../components/RightBlock";
import Modals from "../components/Modals";
import MatchCelebration from "../components/MatchCelebration";
import { requestPushPermission } from "../lib/pushNotifications";
import { getProfilePhotoUrl, calculateAge } from "../utils/helpers";
import { canSeeWhoLiked } from "../utils/accountAccess";
import { useNotifications } from '../context/NotificationContext';
import API from '@/api/axios';
import "../styles/Dashboard.css";
import { v4 as uuidv4 } from 'uuid';
import { useI18n } from "../context/I18nContext";
import {
  getFunnelState,
  hasTrackedUserEvent,
  markFunnelStage,
  markTrackedUserEvent,
} from "../lib/attribution";
import { trackFirstLike, trackFirstMatch, trackProfileCompleted } from "../lib/metaPixel";

const MOBILE_BOTTOM_NAV_HEIGHT = 88;
const PROFILES_PER_PAGE = 10;
const PRELOAD_THRESHOLD = 5;

export default function Dashboard() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [crashError, setCrashError] = useState(null);
  const [activeMobileTab, setActiveMobileTab] = useState('center');
  const [windowWidth, setWindowWidth] = useState(typeof window !== 'undefined' ? window.innerWidth : 1200);
  const [mobileLayout, setMobileLayout] = useState({
    containerHeight: null,
    contentHeight: null,
  });
  const dashboardNavbarRef = useRef(null);
  const mobileBottomNavRef = useRef(null);
  
  // Session tracking for analytics
  const [sessionId] = useState(() => {
    let sid = sessionStorage.getItem('analytics_session_id');
    if (!sid) {
      sid = uuidv4();
      sessionStorage.setItem('analytics_session_id', sid);
    }
    return sid;
  });
  
  // Profile states
  const [profiles, setProfiles] = useState([]);
  const [profileIndex, setProfileIndex] = useState(0);
  const [profilesLoading, setProfilesLoading] = useState(true);
  const [apiError, setApiError] = useState(null);
  const [hasMoreProfiles, setHasMoreProfiles] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [discoveryResetHours, setDiscoveryResetHours] = useState(null);
  const [discoveryDeckSize, setDiscoveryDeckSize] = useState(0);
  const requiresProfileCompletionBlock =
    Boolean(user?.photo_review_required) ||
    Boolean(user?.bio_review_required) ||
    !String(user?.bio || "").trim();
  
  // Animation states
  const [slideDirection, setSlideDirection] = useState(null);
  const [isAnimating, setIsAnimating] = useState(false);
  const [currentPhotoIndex, setCurrentPhotoIndex] = useState(0);
  const [isPhotoAnimating, setIsPhotoAnimating] = useState(false);
  const [userPhotos, setUserPhotos] = useState({});
  
  // Modal states
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState(null);
  const [modalPhotos, setModalPhotos] = useState([]);
  const [modalPhotoIndex, setModalPhotoIndex] = useState(0);
  
  // Interaction states
  const [likesList, setLikesList] = useState([]);
  const [sentLikesIds, setSentLikesIds] = useState([]);
  const [matchesList, setMatchesList] = useState([]);
  const [matchesIds, setMatchesIds] = useState([]);
  const [blockedList, setBlockedList] = useState([]);
  const [blockedIds, setBlockedIds] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [passedProfiles, setPassedProfiles] = useState([]);
  const [coeurLimits, setCoeurLimits] = useState({ can_use: true, remaining: 3, daily_limit: 3, is_unlimited: false });

  // Modal controls
  const [likeModalOpen, setLikeModalOpen] = useState(false);
  const [selectedLike, setSelectedLike] = useState(null);
  const [matchModalOpen, setMatchModalOpen] = useState(false);
  const [matchedProfile, setMatchedProfile] = useState(null);
  const [celebrationProfile, setCelebrationProfile] = useState(null);
  const [celebrationConvId, setCelebrationConvId] = useState(null);
  const [unblockModalOpen, setUnblockModalOpen] = useState(false);
  const [selectedBlocked, setSelectedBlocked] = useState(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [userToReport, setUserToReport] = useState(null);
  
  // Swipe limits
  const [swipeLimits, setSwipeLimits] = useState({
    can_like: true,
    likes_remaining: 10,
    likes_today: 0,
    daily_limit: 10
  });
  
  // Refs for performance
  const likeInProgress = useRef(false);
  const passInProgress = useRef(false);
  const animationFrameRef = useRef(null);
  const swipeTimeoutRef = useRef(null);
  const { notifications } = useNotifications();
  const [isPending, startTransition] = useTransition();
  const initialFetchDone = useRef(false);
  const interactionsFetched = useRef(false);
  const navigationKeyRef = useRef(null);
  const imagePreloadCache = useRef(new Map());
  const pendingProfileLoad = useRef(false);
  const lastLoggedImpressionId = useRef(null);
  const waitingForNextAfterLoad = useRef(false);
  const profileCompletedTrackedRef = useRef(false);
  
  // Helper functions
  const isMatched = useCallback((profileId) => matchesIds.includes(profileId), [matchesIds]);
  const isLiked = useCallback((profileId) => sentLikesIds.includes(profileId), [sentLikesIds]);
  const isBlocked = useCallback((profileId) => blockedIds.includes(profileId), [blockedIds]);
  
  const preloadProfileImages = useCallback((profile) => {
    if (!profile) return;
    if (imagePreloadCache.current.has(profile.id)) return;
    
    const imagesToPreload = [];
    if (profile.profile_photo) {
      imagesToPreload.push(profile.profile_photo);
    }
    
    imagesToPreload.forEach(imageUrl => {
      if (!imagePreloadCache.current.has(imageUrl)) {
        const img = new Image();
        img.src = imageUrl;
        imagePreloadCache.current.set(imageUrl, img);
      }
    });
    imagePreloadCache.current.set(profile.id, true);
  }, []);
  
  // Window resize handler
  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const syncMobileLayout = useCallback(() => {
    if (typeof window === "undefined" || window.innerWidth >= 992) {
      return;
    }

    const viewportHeight = Math.round(window.visualViewport?.height || window.innerHeight || 0);
    const topNavHeight = Math.round(
      dashboardNavbarRef.current?.offsetHeight ||
      document.querySelector(".nm-navbar")?.offsetHeight ||
      64
    );
    const bottomNavHeight = Math.round(
      mobileBottomNavRef.current?.offsetHeight ||
      document.querySelector(".mobile-bottom-nav")?.offsetHeight ||
      MOBILE_BOTTOM_NAV_HEIGHT
    );

    const containerHeight = Math.max(0, viewportHeight - topNavHeight);
    const contentHeight = Math.max(0, containerHeight - bottomNavHeight);

    setMobileLayout((prev) => (
      prev.containerHeight === containerHeight && prev.contentHeight === contentHeight
        ? prev
        : { containerHeight, contentHeight }
    ));
  }, []);

  useEffect(() => {
    if (windowWidth < 992 && requiresProfileCompletionBlock && !['center', 'moi'].includes(activeMobileTab)) {
      setActiveMobileTab('center');
    }
  }, [windowWidth, requiresProfileCompletionBlock, activeMobileTab]);

  useLayoutEffect(() => {
    if (windowWidth >= 992) {
      return undefined;
    }

    syncMobileLayout();

    const handleResize = () => syncMobileLayout();
    window.addEventListener("resize", handleResize);
    window.addEventListener("orientationchange", handleResize);
    window.visualViewport?.addEventListener("resize", handleResize);

    let resizeObserver;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(handleResize);
      if (dashboardNavbarRef.current) {
        resizeObserver.observe(dashboardNavbarRef.current);
      }
      if (mobileBottomNavRef.current) {
        resizeObserver.observe(mobileBottomNavRef.current);
      }
    }

    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("orientationchange", handleResize);
      window.visualViewport?.removeEventListener("resize", handleResize);
      resizeObserver?.disconnect();
    };
  }, [windowWidth, activeMobileTab, requiresProfileCompletionBlock, syncMobileLayout]);
  
  // Error handler
  useEffect(() => {
    const handleError = (event) => {
      console.error('🔥 Caught error:', event.error);
      setCrashError(event.error?.toString() || 'Unknown error');
      event.preventDefault();
    };
    const handleRejection = (event) => {
      console.error('🔥 Unhandled rejection:', event.reason);
      setCrashError(event.reason?.toString() || 'Unhandled promise rejection');
      event.preventDefault();
    };
    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleRejection);
    return () => {
      window.removeEventListener('error', handleError);
      window.removeEventListener('unhandledrejection', handleRejection);
    };
  }, []);
  
  if (crashError) {
    return (
      <div style={{ padding: '40px 20px', textAlign: 'center', minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <h1 style={{ color: '#ff4d6d', marginBottom: '20px' }}>Une erreur s'est produite</h1>
        <div style={{ background: '#f8d7da', border: '1px solid #f5c6cb', borderRadius: '8px', padding: '20px', maxWidth: '800px', width: '100%', textAlign: 'left', overflow: 'auto' }}>
          <pre style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{crashError}</pre>
        </div>
        <button onClick={() => window.location.reload()} style={{ marginTop: '20px', padding: '10px 30px', background: '#ff4d6d', color: 'white', border: 'none', borderRadius: '30px', cursor: 'pointer' }}>
          Recharger la page
        </button>
      </div>
    );
  }
  
  // Fetch functions (identical to original)
  const fetchSwipeLimits = useCallback(async () => {
    try {
      const response = await API.get("/interactions/swipe/limits/");
      setSwipeLimits(response.data);
    } catch (error) {
      console.error("Error fetching swipe limits:", error);
      if (error.response?.status === 401) {
        localStorage.removeItem("access");
        localStorage.removeItem("refresh");
        navigate("/login");
      }
    }
  }, [navigate]);
  
  const fetchUserPhotos = useCallback(async (userId) => {
    if (!userId) return [];
    try {
      const response = await API.get(`/users/${userId}/photos/`);
      const photos = response.data.map(photo => ({
        id: photo.id,
        image: photo.image_url || getProfilePhotoUrl(photo.image),
        uploaded_at: photo.uploaded_at
      }));
      setUserPhotos(prev => ({ ...prev, [userId]: photos }));
      return photos;
    } catch (error) {
      console.error(`Error fetching photos for user ${userId}:`, error);
      return [];
    }
  }, []);
  
  const fetchConversations = useCallback(async () => {
    try {
      const response = await API.get("/chat/conversations/");
      setConversations(response.data);
    } catch (error) {
      console.error("Error fetching conversations:", error);
      if (error.response?.status === 401) {
        localStorage.removeItem("access");
        localStorage.removeItem("refresh");
        navigate("/login");
      }
    }
  }, [navigate]);

  const fetchPassedProfiles = useCallback(async () => {
    try {
      const response = await API.get("/interactions/passes/passed/");
      setPassedProfiles(response.data);
    } catch (error) {
      console.error("Error fetching passed profiles:", error);
    }
  }, []);

  const fetchCoeurLimits = useCallback(async () => {
    try {
      const response = await API.get("/interactions/coeur/limits/");
      setCoeurLimits(response.data);
    } catch (error) {
      console.error("Error fetching coeur limits:", error);
    }
  }, []);
  
  const fetchProfilesBasedOnUser = useCallback(async (page = 1, append = false) => {
    if (!user?.id) return;
    if (append && isLoadingMore) return;
  
    if (!append) setProfilesLoading(true);
    if (append) setIsLoadingMore(true);
  
    try {
      let genderFilter = '';
      if (user.gender === 'male') genderFilter = 'female';
      else if (user.gender === 'female') genderFilter = 'male';
  
      const params = { page, page_size: PROFILES_PER_PAGE };
      if (genderFilter) params.gender = genderFilter;
  
      const response = await API.get("/users/profiles/", { params });
      setDiscoveryResetHours(response.data?.reset_at
        ? Math.max(1, Math.ceil((new Date(response.data.reset_at).getTime() - Date.now()) / 3600000))
        : null);
      setDiscoveryDeckSize(response.data?.deck_size || 0);
  
      let profilesArray = [];
      let hasNext = false;
  
      if (response.data?.results) {
        if (Array.isArray(response.data.results)) {
          profilesArray = response.data.results;
          hasNext = !!response.data.next;
        } else if (response.data.results.profiles) {
          profilesArray = response.data.results.profiles;
          hasNext = !!response.data.next;
        }
      } else if (response.data?.profiles && Array.isArray(response.data.profiles)) {
        profilesArray = response.data.profiles;
        hasNext = false;
      } else if (Array.isArray(response.data)) {
        profilesArray = response.data;
        hasNext = false;
      } else {
        profilesArray = [];
        hasNext = false;
      }
  
      const filteredProfiles = profilesArray.filter(profile => 
        profile.id !== user.id && !blockedIds.includes(profile.id)
      );
  
      let genderFilteredProfiles = filteredProfiles;
      if (genderFilter) {
        genderFilteredProfiles = filteredProfiles.filter(profile => profile.gender === genderFilter);
      }
  
      const transformedProfiles = genderFilteredProfiles.map(profile => ({
        id: profile.id,
        first_name: profile.first_name || "",
        last_name: profile.last_name || "",
        age: profile.age || calculateAge(profile.birth_date),
        bio: profile.bio || "",
        profile_photo: profile.profile_photo_url || getProfilePhotoUrl(profile.profile_photo),
        photos: [],
        location: profile.location || profile.city || "",
        gender: profile.gender,
        height: profile.height,
        passions: profile.passions,
        career: profile.career,
        education: profile.education,
        hobbies: profile.hobbies,
        favorite_music: profile.favorite_music,
        birth_date: profile.birth_date,
        ranking_score: profile.ranking_score || 50,
      }));
  
      if (append) {
        setProfiles(prev => [...prev, ...transformedProfiles]);
        setHasMoreProfiles(hasNext);
      } else {
        setProfiles(transformedProfiles);
        setProfileIndex(0);
        setCurrentPage(1);
        setHasMoreProfiles(hasNext);
        if (transformedProfiles.length > 0) {
          fetchUserPhotos(transformedProfiles[0].id);
        }
      }
    } catch (error) {
      console.error("❌ Error fetching profiles:", error);
      if (!append) {
        setApiError(error.message);
        setProfiles([]);
      }
      if (error.response?.status === 401) {
        localStorage.removeItem("access");
        localStorage.removeItem("refresh");
        navigate("/login");
      }
    } finally {
      setProfilesLoading(false);
      setIsLoadingMore(false);
    }
  }, [user, blockedIds, isLoadingMore, navigate, fetchUserPhotos]);
  
  const loadMoreProfiles = useCallback(() => {
    if (!hasMoreProfiles || isLoadingMore || profilesLoading) return;
    const nextPage = currentPage + 1;
    setCurrentPage(nextPage);
    fetchProfilesBasedOnUser(nextPage, true);
  }, [hasMoreProfiles, isLoadingMore, profilesLoading, currentPage, fetchProfilesBasedOnUser]);
  
  const fetchBlockedUsers = useCallback(async () => {
    try {
      const response = await API.get("/blocked/blocks/");
      const blocked = response.data.map(block => ({
        id: block.blocked,
        first_name: block.blocked_user.first_name || "",
        last_name: block.blocked_user.last_name || "",
        age: block.blocked_user.age,
        bio: block.blocked_user.bio || "",
        photo: block.blocked_user.profile_photo_url || getProfilePhotoUrl(block.blocked_user.profile_photo),
        gender: block.blocked_user.gender,
        block_id: block.id,
        created_at: block.created_at
      }));
      setBlockedList(blocked);
      const blockedIdsArray = blocked.map(b => b.id);
      setBlockedIds(blockedIdsArray);
      return blockedIdsArray;
    } catch (error) {
      console.error("Error fetching blocked users:", error);
      if (error.response?.status === 401) {
        localStorage.removeItem("access");
        localStorage.removeItem("refresh");
        navigate("/login");
      }
      return [];
    }
  }, [navigate]);
  
  const fetchLikesReceived = useCallback(async (currentBlockedIds = blockedIds) => {
    try {
      const response = await API.get("/interactions/likes/received/");
      const likes = response.data.map(like => {
        let age = like.from_user.age;
        if (!age && like.from_user.birth_date) {
          age = calculateAge(like.from_user.birth_date);
        }
        return {
          id: like.from_user.id,
          first_name: like.from_user.first_name || "",
          last_name: like.from_user.last_name || "",
          age: age,
          bio: like.from_user.bio || "",
          photo: like.from_user.profile_photo_url || getProfilePhotoUrl(like.from_user.profile_photo),
          gender: like.from_user.gender,
        };
      });
      const filteredLikes = likes.filter(like => !currentBlockedIds.includes(like.id));
      setLikesList(filteredLikes);
    } catch (error) {
      console.error("Error fetching likes received:", error);
      if (error.response?.status === 401) {
        localStorage.removeItem("access");
        localStorage.removeItem("refresh");
        navigate("/login");
      }
    }
  }, [blockedIds, navigate]);
  
  const fetchSentLikes = useCallback(async () => {
    try {
      const response = await API.get("/interactions/likes/sent/");
      const likedUserIds = response.data.map(like => like.to_user.id);
      setSentLikesIds(likedUserIds);
      if (user?.id && likedUserIds.length > 0) {
        markTrackedUserEvent(user.id, "first_like");
      }
    } catch (error) {
      console.error("Error fetching sent likes:", error);
      if (error.response?.status === 401) {
        localStorage.removeItem("access");
        localStorage.removeItem("refresh");
        navigate("/login");
      }
    }
  }, [navigate, user?.id]);
  
  const fetchMatches = useCallback(async (currentBlockedIds = blockedIds) => {
    if (!user) return;
    try {
      const response = await API.get("/matches/matches/");
      const matches = response.data.map(match => {
        const otherUser = match.user1.id === user.id ? match.user2 : match.user1;
        return {
          id: otherUser.id,
          first_name: otherUser.first_name || "",
          last_name: otherUser.last_name || "",
          age: otherUser.age,
          bio: otherUser.bio || "",
          photo: otherUser.profile_photo_url || getProfilePhotoUrl(otherUser.profile_photo),
          gender: otherUser.gender,
          match_id: match.id,
          created_at: match.created_at
        };
      });
      const filteredMatches = matches.filter(match => !currentBlockedIds.includes(match.id));
      setMatchesList(filteredMatches);
      setMatchesIds(filteredMatches.map(m => m.id));
      if (user?.id && filteredMatches.length > 0) {
        markTrackedUserEvent(user.id, "first_match");
      }
      return filteredMatches;
    } catch (error) {
      console.error("Error fetching matches:", error);
      if (error.response?.status === 401) {
        localStorage.removeItem("access");
        localStorage.removeItem("refresh");
        navigate("/login");
      }
      return [];
    }
  }, [user, blockedIds, navigate]);
  
  const deleteLike = useCallback(async (profileId) => {
    try {
      await API.delete(`/interactions/unlike/${profileId}/`);
      return true;
    } catch (error) {
      console.error("Error deleting like:", error);
      return false;
    }
  }, []);
  
  const deleteMatch = useCallback(async (matchId) => {
    if (!matchId) return false;
    try {
      await API.delete(`/matches/unmatch/${matchId}/`);
      return true;
    } catch (error) {
      console.error("Error deleting match:", error);
      return false;
    }
  }, []);
  
  const trackPass = useCallback(async (profileId) => {
    if (user?.id === profileId || isLiked(profileId)) return;
    try {
      await API.post("/interactions/swipe/pass/", { to_user_id: profileId });
      fetchSwipeLimits();
    } catch (error) {
      console.error("Failed to record pass:", error);
      if (error.response?.status === 401) {
        localStorage.removeItem("access");
        localStorage.removeItem("refresh");
        navigate("/login");
      }
    }
  }, [user, isLiked, fetchSwipeLimits, navigate]);
  
  const createMatch = useCallback(async (otherUserId) => {
    try {
      const response = await API.post("/matches/match/create/", {
        user1_id: user.id,
        user2_id: otherUserId
      });
      return {
        ok: response.status === 201 || response.status === 200,
        created: response.status === 201,
      };
    } catch (error) {
      console.error("Error creating match:", error);
      return { ok: false, created: false };
    }
  }, [user]);
  
  const checkForMatch = useCallback(async (likedUserId) => {
    if (isBlocked(likedUserId)) return;
    const theyLikeMe = likesList.some(like => like.id === likedUserId);
    if (theyLikeMe && !matchesIds.includes(likedUserId)) {
      const hadMatchesBefore = matchesIds.length > 0 || hasTrackedUserEvent(user?.id, "first_match");
      const matchResult = await createMatch(likedUserId);
      if (matchResult.ok) {
        const refreshedMatches = await fetchMatches(blockedIds);
        await fetchConversations();
        if (!hadMatchesBefore && refreshedMatches.length > 0) {
          trackFirstMatch(user?.id);
          markFunnelStage(user?.id, "first_match");
        }
        const matchedProfileFound = likesList.find(like => like.id === likedUserId);
        if (matchedProfileFound) {
          // Fetch the new conversation id so celebration can link to it
          fetchConversations().then(convs => {
            const conv = convs?.find(c =>
              c.other_user?.id === likedUserId || c.match?.user1_id === likedUserId || c.match?.user2_id === likedUserId
            );
            setCelebrationConvId(conv?.id || null);
          }).catch(() => {});
          setCelebrationProfile(matchedProfileFound);
          document.body.style.overflow = 'hidden';
          // Request push permission on first successful match
          requestPushPermission().catch(() => {});
        }
      }
    }
  }, [isBlocked, likesList, matchesIds, createMatch, fetchMatches, fetchConversations, blockedIds, user?.id]);
  
  const goToMessenger = useCallback(async (profileId) => {
    const conversation = conversations.find(conv => conv.other_user?.id === profileId);
    if (conversation) {
      navigate(`/messages?conversation=${conversation.id}`);
    } else {
      const match = matchesList.find(m => m.id === profileId);
      if (match?.match_id) {
        try {
          const response = await API.post("/chat/conversations/create/", { match_id: match.match_id });
          await fetchConversations();
          navigate(`/messages?conversation=${response.data.id}`);
        } catch (error) {
          console.error("Error creating conversation:", error);
          navigate('/messages');
        }
      } else {
        navigate('/messages');
      }
    }
  }, [conversations, matchesList, navigate, fetchConversations]);
  
  const goToProfile = useCallback((profileId) => navigate(`/profile/${profileId}`), [navigate]);
  const goToMyProfile = useCallback(() => navigate('/profile'), [navigate]);
  const reloadProfiles = useCallback(() => {
    setCurrentPage(1);
    fetchProfilesBasedOnUser(1, false);
  }, [fetchProfilesBasedOnUser]);
  
  const goNextProfile = useCallback(() => {
    if (pendingProfileLoad.current) return;
    const nextIndex = profileIndex + 1;
    
    if (nextIndex < profiles.length) {
      const nextProfile = profiles[nextIndex];
      preloadProfileImages(nextProfile);
      if (nextIndex + 1 < profiles.length) {
        preloadProfileImages(profiles[nextIndex + 1]);
      }
      setProfileIndex(nextIndex);
      
      if (profiles.length - nextIndex <= PRELOAD_THRESHOLD && hasMoreProfiles && !isLoadingMore) {
        if (window.requestIdleCallback) {
          window.requestIdleCallback(() => loadMoreProfiles(), { timeout: 500 });
        } else {
          setTimeout(() => loadMoreProfiles(), 50);
        }
      }
    } else if (hasMoreProfiles && !isLoadingMore && !pendingProfileLoad.current) {
      waitingForNextAfterLoad.current = true;
      pendingProfileLoad.current = true;
      startTransition(() => {
        loadMoreProfiles();
      });
      setTimeout(() => {
        pendingProfileLoad.current = false;
        waitingForNextAfterLoad.current = false;
      }, 3000);
    } else {
      setProfiles([]);
      setProfileIndex(0);
    }
  }, [profileIndex, profiles, hasMoreProfiles, isLoadingMore, loadMoreProfiles, preloadProfileImages]);
  
  useEffect(() => {
    if (!isLoadingMore && waitingForNextAfterLoad.current && profiles.length > profileIndex + 1) {
      waitingForNextAfterLoad.current = false;
      pendingProfileLoad.current = false;
      setProfileIndex(profileIndex + 1);
    }
  }, [isLoadingMore, profiles.length, profileIndex]);
  
  const currentProfile = useMemo(() => {
    if (!profiles.length || profileIndex >= profiles.length) return null;
    if (user && profiles[profileIndex]?.id === user.id) return null;
    return profiles[profileIndex];
  }, [profiles, profileIndex, user]);
  
  useEffect(() => {
    if (currentProfile && currentProfile.id && sessionId) {
      if (lastLoggedImpressionId.current !== currentProfile.id) {
        lastLoggedImpressionId.current = currentProfile.id;
        
        API.post("noumatch-admin/analytics/impression/", {
            viewed_user_id: currentProfile.id,
            feed_position: profileIndex,
            ranking_score: currentProfile.ranking_score || 50,
            session_id: sessionId,
            device_type: window.innerWidth < 992 ? 'mobile' : 'desktop'
          })
        .then(data => {
          if (data.data?.id) {
          }
        })
        .catch(err => console.error('❌ Failed to log impression:', err));
      }
    }
  }, [currentProfile, profileIndex, sessionId]);
  
  const triggerSlide = useCallback((direction) => {
    if (isAnimating) return;
    if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    setIsAnimating(true);
    setSlideDirection(direction);
    animationFrameRef.current = requestAnimationFrame(() => {
      if (swipeTimeoutRef.current) clearTimeout(swipeTimeoutRef.current);
      swipeTimeoutRef.current = setTimeout(() => {
        startTransition(() => goNextProfile());
        setSlideDirection(null);
        setTimeout(() => setIsAnimating(false), 50);
        swipeTimeoutRef.current = null;
      }, 150);
    });
  }, [isAnimating, goNextProfile]);
  
  const handleLike = useCallback(async () => {
    if (!currentProfile || isAnimating || likeInProgress.current || isBlocked(currentProfile.id)) return;
    if (!swipeLimits.can_like) {
      alert(`Limite de likes atteinte (${swipeLimits.daily_limit}/jour). Passez à premium pour continuer !`);
      return;
    }
    likeInProgress.current = true;
    triggerSlide("right");
    
    API.post("noumatch-admin/analytics/impression/update/", {
        viewed_user_id: currentProfile.id,
        swipe_action: 'like',
        session_id: sessionId
      }).catch(err => console.error('Failed to update impression:', err));
    
    setTimeout(async () => {
      try {
        await API.post("/interactions/like/", { to_user_id: currentProfile.id });
        await API.post("/interactions/swipe/like/", { to_user_id: currentProfile.id }).catch(() => {});
        if (!sentLikesIds.includes(currentProfile.id)) {
          trackFirstLike(user?.id);
          markFunnelStage(user?.id, "first_like");
        }
        startTransition(() => {
          setSentLikesIds(prev => [...prev, currentProfile.id]);
          fetchSwipeLimits();
        });
        await checkForMatch(currentProfile.id);
      } catch (error) {
        console.error("Error liking profile:", error);
        if (error.response?.status === 401) {
          localStorage.removeItem("access");
          localStorage.removeItem("refresh");
          navigate("/login");
        }
      } finally {
        likeInProgress.current = false;
      }
    }, 50);
  }, [currentProfile, isAnimating, isBlocked, swipeLimits, triggerSlide, navigate, checkForMatch, fetchSwipeLimits, sessionId, sentLikesIds, user?.id]);
  
  const handlePass = useCallback(() => {
    if (!currentProfile || isAnimating || passInProgress.current || isBlocked(currentProfile.id)) return;
    passInProgress.current = true;
    triggerSlide("left");
    
    API.post("noumatch-admin/analytics/impression/update/", {
        viewed_user_id: currentProfile.id,
        swipe_action: 'pass',
        session_id: sessionId
      }).catch(err => console.error('Failed to update impression:', err));
    
    setTimeout(() => {
      trackPass(currentProfile.id);
      passInProgress.current = false;
    }, 50);
  }, [currentProfile, isAnimating, isBlocked, triggerSlide, trackPass, sessionId]);
  
  const handleLoadMore = useCallback(() => {
    if (!hasMoreProfiles || isLoadingMore || profilesLoading) return;
    const next = currentPage + 1;
    setCurrentPage(next);
    fetchProfilesBasedOnUser(next, true);
  }, [hasMoreProfiles, isLoadingMore, profilesLoading, currentPage, fetchProfilesBasedOnUser]);

  const getCurrentProfilePhotos = useCallback(() => {
    if (!currentProfile) return [];
    const photos = [];
    if (currentProfile.profile_photo) {
      photos.push({ id: 'main', image: currentProfile.profile_photo, is_main: true });
    }
    const galleryPhotos = userPhotos[currentProfile.id] || [];
    galleryPhotos.forEach(photo => photos.push(photo));
    return photos;
  }, [currentProfile, userPhotos]);
  
  const getCurrentPhotoUrl = useCallback(() => {
    if (!currentProfile) return null;
    const photos = getCurrentProfilePhotos();
    if (photos.length > 0 && currentPhotoIndex < photos.length) {
      return photos[currentPhotoIndex]?.image;
    }
    return currentProfile.profile_photo;
  }, [currentProfile, currentPhotoIndex, getCurrentProfilePhotos]);
  
  const goToNextPhoto = useCallback((e) => {
    e?.stopPropagation();
    const photos = getCurrentProfilePhotos();
    if (isPhotoAnimating || photos.length <= 1) return;
    setIsPhotoAnimating(true);
    setTimeout(() => {
      setCurrentPhotoIndex(prev => (prev + 1) % photos.length);
      setIsPhotoAnimating(false);
    }, 200);
  }, [getCurrentProfilePhotos, isPhotoAnimating]);
  
  const goToPrevPhoto = useCallback((e) => {
    e?.stopPropagation();
    const photos = getCurrentProfilePhotos();
    if (isPhotoAnimating || photos.length <= 1) return;
    setIsPhotoAnimating(true);
    setTimeout(() => {
      setCurrentPhotoIndex(prev => (prev - 1 + photos.length) % photos.length);
      setIsPhotoAnimating(false);
    }, 200);
  }, [getCurrentProfilePhotos, isPhotoAnimating]);
  
  const openPhotoModal = useCallback((photoUrl) => {
    if (!currentProfile) return;
    const photos = getCurrentProfilePhotos();
    if (!photos.length) return;
    setModalPhotos(photos.map(p => p.image));
    const index = photos.findIndex(p => p.image === photoUrl);
    setModalPhotoIndex(index >= 0 ? index : currentPhotoIndex);
    setSelectedPhoto(photoUrl);
    setPhotoModalOpen(true);
    document.body.style.overflow = 'hidden';
  }, [currentProfile, getCurrentProfilePhotos, currentPhotoIndex]);
  
  const closePhotoModal = useCallback(() => {
    setPhotoModalOpen(false);
    setSelectedPhoto(null);
    setModalPhotos([]);
    document.body.style.overflow = 'unset';
  }, []);
  
  const handleBlock = useCallback(async (profile) => {
    if (!profile) return;
    try {
      const response = await API.post("/blocked/blocks/", { blocked: profile.id });
      if (sentLikesIds.includes(profile.id)) await deleteLike(profile.id);
      if (matchesIds.includes(profile.id)) {
        const match = matchesList.find(m => m.id === profile.id);
        if (match?.match_id) await deleteMatch(match.match_id);
      }
      setBlockedIds(prev => [...prev, profile.id]);
      setBlockedList(prev => {
        if (prev.some(b => b.id === profile.id)) return prev;
        return [{
          id: profile.id,
          first_name: profile.first_name,
          last_name: profile.last_name,
          age: profile.age,
          bio: profile.bio,
          photo: profile.photo,
          gender: profile.gender,
          block_id: response.data.id
        }, ...prev];
      });
      setMatchesList(prev => prev.filter(m => m.id !== profile.id));
      setMatchesIds(prev => prev.filter(id => id !== profile.id));
      setLikesList(prev => prev.filter(l => l.id !== profile.id));
      setSentLikesIds(prev => prev.filter(id => id !== profile.id));
      setProfiles(prev => prev.filter(p => p.id !== profile.id));
      if (likeModalOpen) setLikeModalOpen(false);
      if (matchModalOpen) setMatchModalOpen(false);
      fetchConversations();
    } catch (error) {
      console.error("Error blocking user:", error);
      if (error.response?.status === 401) {
        localStorage.removeItem("access");
        localStorage.removeItem("refresh");
        navigate("/login");
      }
    }
  }, [sentLikesIds, matchesIds, matchesList, deleteLike, deleteMatch, fetchConversations, likeModalOpen, matchModalOpen, navigate]);
  
  const handleUnblock = useCallback(async (profile) => {
    if (!profile) return;
    try {
      await API.delete(`/blocked/blocks/${profile.id}/unblock/`);
      setBlockedIds(prev => prev.filter(id => id !== profile.id));
      setBlockedList(prev => prev.filter(b => b.id !== profile.id));
      setUnblockModalOpen(false);
      setSelectedBlocked(null);
      fetchProfilesBasedOnUser(1, false);
      fetchLikesReceived(blockedIds.filter(id => id !== profile.id));
      fetchMatches(blockedIds.filter(id => id !== profile.id));
      fetchConversations();
    } catch (error) {
      console.error("Error unblocking user:", error);
    }
  }, [fetchProfilesBasedOnUser, fetchLikesReceived, fetchMatches, fetchConversations, blockedIds]);
  
  const handleCoeur = useCallback(async () => {
    if (!currentProfile || (!coeurLimits.is_unlimited && !coeurLimits.can_use)) return;
    try {
      await API.post("/interactions/like/", { to_user_id: currentProfile.id, type: 'coup_de_coeur' });
      if (!coeurLimits.is_unlimited) {
        setCoeurLimits(prev => ({ ...prev, remaining: Math.max(0, prev.remaining - 1), can_use: prev.remaining > 1 }));
      }
      await checkForMatch(currentProfile.id);
    } catch (err) {
      if (err.response?.status === 403) alert("Limite de Coups de Coeur atteinte pour aujourd'hui.");
      console.error("Coeur error:", err);
    }
  }, [currentProfile, coeurLimits, checkForMatch]);

  const openReportModal = useCallback((user) => {
    setUserToReport(user);
    setReportModalOpen(true);
    document.body.style.overflow = 'hidden';
  }, []);
  
  const closeReportModal = useCallback(() => {
    setReportModalOpen(false);
    setUserToReport(null);
    document.body.style.overflow = 'unset';
  }, []);
  
  const openLikeModal = useCallback((p) => {
    if (!canSeeWhoLiked(user)) return;
    setSelectedLike(p);
    setLikeModalOpen(true);
    document.body.style.overflow = 'hidden';
  }, [user]);
  
  const closeLikeModal = useCallback(() => {
    setLikeModalOpen(false);
    setSelectedLike(null);
    document.body.style.overflow = 'unset';
  }, []);
  
  const handleLikeBack = useCallback(async () => {
    if (!selectedLike) return;
    try {
      await API.post("/interactions/like/", { to_user_id: selectedLike.id });
      await API.post("/interactions/swipe/like/", { to_user_id: selectedLike.id }).catch(() => {});
      setSentLikesIds(prev => (prev.includes(selectedLike.id) ? prev : [...prev, selectedLike.id]));
      await checkForMatch(selectedLike.id);
      await fetchSentLikes();
      await fetchMatches(blockedIds);
      await fetchLikesReceived(blockedIds);
      closeLikeModal();
    } catch (error) {
      console.error("Error returning like:", error);
      closeLikeModal();
    }
  }, [selectedLike, checkForMatch, closeLikeModal, fetchSentLikes, fetchMatches, fetchLikesReceived, blockedIds]);
  
  const handleUnlikeFromModal = useCallback(async () => {
    if (!selectedLike) return;
    const activeMatch = matchesList.find(match => match.id === selectedLike.id);
    const success = await deleteLike(selectedLike.id);
    if (success) {
      if (activeMatch?.match_id) {
        await deleteMatch(activeMatch.match_id);
      }
      setSentLikesIds(prev => prev.filter(id => id !== selectedLike.id));
      setMatchesList(prev => prev.filter(match => match.id !== selectedLike.id));
      setMatchesIds(prev => prev.filter(id => id !== selectedLike.id));
      setLikesList(prev => (
        prev.some(like => like.id === selectedLike.id)
          ? prev
          : [selectedLike, ...prev]
      ));
      await fetchSentLikes();
      await fetchLikesReceived(blockedIds);
      await fetchMatches(blockedIds);
      await fetchConversations();
      closeLikeModal();
    }
  }, [selectedLike, matchesList, deleteLike, deleteMatch, closeLikeModal, fetchSentLikes, fetchLikesReceived, fetchMatches, fetchConversations, blockedIds]);
  
  const handleUnmatch = useCallback(async (profile) => {
    if (!profile?.id) return;
    const resolvedMatchId = profile.match_id || matchesList.find(m => m.id === profile.id)?.match_id;
    if (!resolvedMatchId) return;
    const success = await deleteMatch(resolvedMatchId);
    if (success) {
      await deleteLike(profile.id);
      setMatchesList(prev => prev.filter(m => m.id !== profile.id));
      setMatchesIds(prev => prev.filter(id => id !== profile.id));
      setSentLikesIds(prev => prev.filter(id => id !== profile.id));
      setLikesList(prev => (
        prev.some(like => like.id === profile.id)
          ? prev
          : [{
              id: profile.id,
              first_name: profile.first_name || "",
              last_name: profile.last_name || "",
              age: profile.age,
              bio: profile.bio || "",
              photo: profile.photo || profile.profile_photo || "",
              gender: profile.gender
            }, ...prev]
      ));
      await fetchLikesReceived(blockedIds);
      await fetchSentLikes();
      await fetchMatches(blockedIds);
      closeMatchModal();
      await fetchConversations();
    }
  }, [deleteMatch, deleteLike, matchesList, fetchLikesReceived, fetchSentLikes, fetchMatches, fetchConversations, blockedIds]);
  
  const openMatchModalFor = useCallback((profile) => {
    setMatchedProfile(profile);
    setMatchModalOpen(true);
    document.body.style.overflow = 'hidden';
  }, []);
  
  const closeMatchModal = useCallback(() => {
    setMatchModalOpen(false);
    setMatchedProfile(null);
    document.body.style.overflow = 'unset';
  }, []);
  
  const openUnblockModal = useCallback((profile) => {
    setSelectedBlocked(profile);
    setUnblockModalOpen(true);
    document.body.style.overflow = 'hidden';
  }, []);
  
  const closeUnblockModal = useCallback(() => {
    setUnblockModalOpen(false);
    setSelectedBlocked(null);
    document.body.style.overflow = 'unset';
  }, []);
  
  // Effects
  useEffect(() => {
    const token = localStorage.getItem("access");
    if (!token) {
      navigate("/login");
      return;
    }
    const fetchUser = async () => {
      try {
        const response = await API.get("/users/me/");
        setUser({
          ...response.data,
          profile_photo: response.data.profile_photo_url || response.data.profile_photo
        });
      } catch (error) {
        console.error("Error fetching user:", error);
        if (error.response?.status === 401) {
          localStorage.removeItem("access");
          localStorage.removeItem("refresh");
          navigate("/login");
        }
      } finally {
        setLoading(false);
      }
    };
    fetchUser();
  }, [navigate]);
  
  useEffect(() => {
    if (user && !initialFetchDone.current) {
      initialFetchDone.current = true;
      fetchSwipeLimits();
      fetchProfilesBasedOnUser(1, false);
    }
  }, [user, fetchSwipeLimits, fetchProfilesBasedOnUser]);

  useEffect(() => {
    if (!user?.id || profileCompletedTrackedRef.current) return;

    const funnelState = getFunnelState(user.id);
    const shouldConsiderProfileCompletion =
      funnelState.registration_started || funnelState.otp_verified || funnelState.profile_completed;
    const isProfileReadyForDiscovery =
      Boolean(user.profile_photo) &&
      Boolean(String(user.bio || "").trim()) &&
      !user.photo_review_required &&
      !user.bio_review_required;

    if (!shouldConsiderProfileCompletion || !isProfileReadyForDiscovery) {
      return;
    }

    if (!hasTrackedUserEvent(user.id, "profile_completed")) {
      trackProfileCompleted();
      markTrackedUserEvent(user.id, "profile_completed");
    }

    markFunnelStage(user.id, "profile_completed");
    profileCompletedTrackedRef.current = true;
  }, [user]);
  
  useEffect(() => {
    if (!user || interactionsFetched.current) return;
    const fetchAllInteractions = async () => {
      interactionsFetched.current = true;
      const blockedIdsArray = await fetchBlockedUsers();
      await Promise.all([
        fetchLikesReceived(blockedIdsArray),
        fetchSentLikes(),
        fetchMatches(blockedIdsArray),
        fetchConversations()
      ]);
    };
    fetchAllInteractions();
  }, [user, fetchBlockedUsers, fetchLikesReceived, fetchSentLikes, fetchMatches, fetchConversations]);
  
  useEffect(() => {
    if (currentProfile?.id) {
      preloadProfileImages(currentProfile);
      const nextIndex = profileIndex + 1;
      if (nextIndex < profiles.length) {
        preloadProfileImages(profiles[nextIndex]);
      }
    }
  }, [currentProfile, profileIndex, profiles, preloadProfileImages]);
  
  useEffect(() => {
    if (profiles.length > 0 && !profilesLoading) {
      const profilesToPreload = profiles.slice(0, Math.min(3, profiles.length));
      profilesToPreload.forEach(profile => {
        preloadProfileImages(profile);
      });
    }
  }, [profiles, profilesLoading, preloadProfileImages]);
  
  useEffect(() => {
    setCurrentPhotoIndex(0);
    if (currentProfile?.id) {
      fetchUserPhotos(currentProfile.id);
    }
  }, [currentProfile, fetchUserPhotos]);
  
  useEffect(() => {
    if (!notifications.length || !user) return;
    const lastNotif = notifications[0];
    if (lastNotif.type === 'new_match') {
      fetchMatches(blockedIds);
      fetchConversations().then(convs => {
        // Show celebration for the newest match received via push
        const newest = convs?.[0];
        if (newest?.other_user) {
          setCelebrationProfile(newest.other_user);
          setCelebrationConvId(newest.id);
          document.body.style.overflow = 'hidden';
        }
      }).catch(() => {});
    } else if (lastNotif.type === 'new_like') {
      fetchLikesReceived(blockedIds);
    } else if (lastNotif.type === 'new_message') {
      fetchConversations();
    }
  }, [notifications, user, blockedIds, fetchMatches, fetchConversations, fetchLikesReceived]);

  // Refresh profiles when user navigates back from ProfileDetail
  useEffect(() => {
    if (navigationKeyRef.current === null) {
      navigationKeyRef.current = location.key;
      return;
    }
    if (location.key !== navigationKeyRef.current) {
      navigationKeyRef.current = location.key;
      if (user) {
        fetchProfilesBasedOnUser(1, false);
        setCurrentPage(1);
        fetchCoeurLimits();
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);
  
  useEffect(() => {
    return () => {
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
      if (swipeTimeoutRef.current) clearTimeout(swipeTimeoutRef.current);
      imagePreloadCache.current.clear();
    };
  }, []);
  
  const centerCardStyle = {
    borderRadius: windowWidth < 992 ? "0px" : "24px",
    transition: "transform 0.25s cubic-bezier(0.2, 0.8, 0.4, 1), opacity 0.2s ease",
    transform: slideDirection === "left" 
      ? "translateX(-70%) rotate(-2deg)" 
      : slideDirection === "right" 
      ? "translateX(70%) rotate(2deg)" 
      : "translateX(0)",
    opacity: slideDirection ? 0 : 1,
    height: "100%",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    backgroundColor: "#ffffff",
    boxShadow: windowWidth < 992 ? "none" : "0 4px 20px rgba(0,0,0,0.1)",
    willChange: "transform",
    transformStyle: "preserve-3d",
    backfaceVisibility: "hidden",
  };
  
  const renderMobileContent = () => {
    const convUserIds = new Set(conversations.map(c => c.other_user?.id).filter(Boolean));
    const unmessagedMatches = matchesList.filter(m => !convUserIds.has(m.id));

    switch(activeMobileTab) {
      case 'conversations':
        return (
          <div style={{ overflowY: 'auto', height: '100%', background: '#fff' }}>
            {unmessagedMatches.length > 0 && (
              <div style={{ padding: '16px 16px 0' }}>
                <p style={{ fontSize: '0.72rem', fontWeight: 700, color: '#8e8e93', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '12px' }}>
                  Nouveaux matchs
                </p>
                <div style={{ display: 'flex', gap: '14px', overflowX: 'auto', paddingBottom: '16px' }}>
                  {unmessagedMatches.map(m => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => navigate(`/messages/${m.id}`)}
                      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', cursor: 'pointer', flexShrink: 0, background: 'none', border: 'none', padding: 0 }}
                    >
                      <img
                        src={m.photo || getProfilePhotoUrl(null)}
                        alt={m.first_name}
                        style={{ width: '62px', height: '62px', borderRadius: '50%', objectFit: 'cover', border: '2.5px solid #7C3AED' }}
                      />
                      <span style={{ fontSize: '11px', marginTop: '5px', color: '#333', fontWeight: 500 }}>{m.first_name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div style={{ borderTop: unmessagedMatches.length > 0 ? '1px solid #f0f0f0' : 'none' }}>
              {conversations.length > 0 ? conversations.map(conv => (
                <div
                  key={conv.id}
                  onClick={() => navigate(`/messages/${conv.other_user?.id}`)}
                  style={{ display: 'flex', alignItems: 'center', padding: '12px 16px', gap: '12px', cursor: 'pointer', borderBottom: '1px solid #f7f7f7' }}
                >
                  <img
                    src={conv.other_user?.profile_photo || getProfilePhotoUrl(null)}
                    alt={conv.other_user?.first_name}
                    style={{ width: '52px', height: '52px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontWeight: 600, fontSize: '0.9rem', color: '#1a1a1a' }}>{conv.other_user?.first_name}</span>
                      {conv.unread_count > 0 && (
                        <span style={{ background: '#ff4d6d', color: '#fff', borderRadius: '10px', padding: '2px 7px', fontSize: '11px', fontWeight: 700, flexShrink: 0 }}>
                          {conv.unread_count}
                        </span>
                      )}
                    </div>
                    <p style={{ fontSize: '0.8rem', color: '#8e8e93', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {conv.last_message?.content || 'Dites bonjour 👋'}
                    </p>
                  </div>
                </div>
              )) : (
                <div style={{ textAlign: 'center', padding: '48px 24px', color: '#8e8e93' }}>
                  <i className="fas fa-comments" style={{ fontSize: '2.5rem', marginBottom: '12px', display: 'block' }}></i>
                  <p style={{ margin: 0 }}>Pas encore de conversations. Découvrez des profils et matchez !</p>
                </div>
              )}
            </div>
          </div>
        );

      case 'moi':
        return (
          <div style={{ overflowY: 'auto', height: '100%', background: '#f5f7fb' }}>
            <div style={{ textAlign: 'center', padding: '28px 20px 20px', background: '#fff', borderBottom: '1px solid #f0f0f0' }}>
              <img
                src={getProfilePhotoUrl(user?.profile_photo)}
                alt={user?.first_name}
                className="rounded-circle"
                style={{ width: '82px', height: '82px', objectFit: 'cover', border: '3px solid #ff4d6d', marginBottom: '12px' }}
              />
              <h5 style={{ fontWeight: 700, marginBottom: '2px' }}>{user?.first_name} {user?.last_name}</h5>
              <p style={{ color: '#8e8e93', fontSize: '0.82rem', margin: '0 0 16px' }}>{user?.email}</p>
              <button onClick={goToMyProfile} className="btn btn-outline-danger rounded-pill px-4 py-1" style={{ fontSize: '0.88rem' }}>
                Voir mon profil
              </button>
            </div>

            <div style={{ margin: '16px 16px 0', background: '#fff', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
              {canSeeWhoLiked(user) && (
                <button
                  onClick={() => setActiveMobileTab('likes')}
                  style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '15px 16px', border: 'none', background: 'transparent', borderBottom: '1px solid #f5f5f5', cursor: 'pointer' }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#1a1a1a', fontWeight: 500 }}>
                    <i className="fas fa-star" style={{ color: '#8B30C9', width: '16px' }}></i>
                    Qui vous a aimé
                    {likesList.length > 0 && <span className="badge bg-secondary rounded-pill" style={{ fontSize: '11px' }}>{likesList.length}</span>}
                  </span>
                  <i className="fas fa-chevron-right" style={{ color: '#c7c7cc', fontSize: '12px' }}></i>
                </button>
              )}
              <button
                onClick={() => setActiveMobileTab('matches')}
                style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '15px 16px', border: 'none', background: 'transparent', borderBottom: '1px solid #f5f5f5', cursor: 'pointer' }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#1a1a1a', fontWeight: 500 }}>
                  <i className="fas fa-heart" style={{ color: '#FF2D55', width: '16px' }}></i>
                  Vos matchs
                  {matchesList.length > 0 && <span className="badge bg-secondary rounded-pill" style={{ fontSize: '11px' }}>{matchesList.length}</span>}
                </span>
                <i className="fas fa-chevron-right" style={{ color: '#c7c7cc', fontSize: '12px' }}></i>
              </button>
              <button
                onClick={() => { fetchPassedProfiles(); setActiveMobileTab('passed'); }}
                style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '15px 16px', border: 'none', background: 'transparent', borderBottom: '1px solid #f5f5f5', cursor: 'pointer' }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#1a1a1a', fontWeight: 500 }}>
                  <i className="fas fa-undo" style={{ color: '#7C3AED', width: '16px' }}></i>
                  Profils passés
                </span>
                <i className="fas fa-chevron-right" style={{ color: '#c7c7cc', fontSize: '12px' }}></i>
              </button>
              <button
                onClick={() => setActiveMobileTab('blocks')}
                style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '15px 16px', border: 'none', background: 'transparent', cursor: 'pointer' }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#1a1a1a', fontWeight: 500 }}>
                  <i className="fas fa-ban" style={{ color: '#ff4d6d', width: '16px' }}></i>
                  Utilisateurs bloqués
                  {blockedList.length > 0 && <span className="badge bg-secondary rounded-pill" style={{ fontSize: '11px' }}>{blockedList.length}</span>}
                </span>
                <i className="fas fa-chevron-right" style={{ color: '#c7c7cc', fontSize: '12px' }}></i>
              </button>
            </div>

            <div style={{ padding: '16px' }}>
              <button
                onClick={() => { localStorage.removeItem("access"); localStorage.removeItem("refresh"); navigate("/login"); }}
                className="btn btn-outline-secondary w-100 rounded-pill"
              >
                Déconnexion
              </button>
            </div>
          </div>
        );

      case 'blocks':
        return (
          <div style={{ overflowY: 'auto', height: '100%', background: '#f5f7fb' }}>
            <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px', background: '#fff', borderBottom: '1px solid #f0f0f0' }}>
              <button onClick={() => setActiveMobileTab('moi')} style={{ background: 'none', border: 'none', color: '#ff4d6d', fontWeight: 600, padding: '0 12px 0 0', cursor: 'pointer' }}>
                <i className="fas fa-chevron-left me-1"></i>Retour
              </button>
              <span style={{ fontWeight: 700, fontSize: '1rem' }}>Utilisateurs bloqués</span>
            </div>
            <div style={{ padding: '16px' }}>
              {blockedList.length > 0 ? (
                <AvatarRow items={blockedList} onClickAvatar={openUnblockModal} />
              ) : (
                <div style={{ textAlign: 'center', padding: '40px 20px', color: '#8e8e93' }}>
                  <i className="fas fa-ban" style={{ fontSize: '2.5rem', marginBottom: '12px', display: 'block' }}></i>
                  <p style={{ margin: 0 }}>{t("dashboard.noBlockedYet")}</p>
                </div>
              )}
            </div>
          </div>
        );

      case 'passed':
        return (
          <div style={{ overflowY: 'auto', height: '100%', background: '#f5f7fb' }}>
            <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px', background: '#fff', borderBottom: '1px solid #f0f0f0' }}>
              <button onClick={() => setActiveMobileTab('moi')} style={{ background: 'none', border: 'none', color: '#ff4d6d', fontWeight: 600, padding: '0 12px 0 0', cursor: 'pointer' }}>
                <i className="fas fa-chevron-left me-1"></i>Retour
              </button>
              <span style={{ fontWeight: 700, fontSize: '1rem' }}>Profils passés</span>
            </div>
            <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {passedProfiles.length > 0 ? passedProfiles.map(p => (
                <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '12px', background: '#fff', borderRadius: '14px', padding: '12px 14px', boxShadow: '0 2px 6px rgba(0,0,0,0.05)' }}>
                  <img src={p.profile_photo || getProfilePhotoUrl(null)} alt={p.first_name} style={{ width: '50px', height: '50px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, color: '#1a1a1a' }}>{p.first_name}</div>
                    <div style={{ fontSize: '0.78rem', color: '#7C3AED', marginTop: '3px' }}>
                      <i className="fas fa-clock me-1"></i>
                      Ce profil réapparaîtra dans {p.hours_remaining}h
                    </div>
                  </div>
                </div>
              )) : (
                <div style={{ textAlign: 'center', padding: '40px 20px', color: '#8e8e93' }}>
                  <i className="fas fa-undo" style={{ fontSize: '2.5rem', marginBottom: '12px', display: 'block', color: '#7C3AED' }}></i>
                  <p style={{ margin: 0 }}>Aucun profil passé pour l'instant.</p>
                </div>
              )}
            </div>
          </div>
        );

      case 'matches':
        return (
          <div style={{ overflowY: 'auto', height: '100%', background: '#f5f7fb' }}>
            <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px', background: '#fff', borderBottom: '1px solid #f0f0f0' }}>
              <button onClick={() => setActiveMobileTab('moi')} style={{ background: 'none', border: 'none', color: '#ff4d6d', fontWeight: 600, padding: '0 12px 0 0', cursor: 'pointer' }}>
                <i className="fas fa-chevron-left me-1"></i>Retour
              </button>
              <span style={{ fontWeight: 700, fontSize: '1rem' }}>Vos matchs</span>
            </div>
            <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {matchesList.length > 0 ? matchesList.map(m => (
                <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: '12px', background: '#fff', borderRadius: '14px', padding: '12px 14px', boxShadow: '0 2px 6px rgba(0,0,0,0.05)' }}>
                  <img src={m.photo || getProfilePhotoUrl(null)} alt={m.first_name} style={{ width: '50px', height: '50px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0, border: '2px solid #FF2D55' }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, color: '#1a1a1a' }}>{m.first_name}</div>
                  </div>
                  <button
                    onClick={() => navigate(`/messages/${m.id}`)}
                    style={{ background: '#FF2D55', color: '#fff', border: 'none', borderRadius: '20px', padding: '7px 14px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', flexShrink: 0 }}
                  >
                    Message
                  </button>
                </div>
              )) : (
                <div style={{ textAlign: 'center', padding: '40px 20px', color: '#8e8e93' }}>
                  <i className="fas fa-heart" style={{ fontSize: '2.5rem', marginBottom: '12px', display: 'block', color: '#FF2D55' }}></i>
                  <p style={{ margin: 0 }}>Pas encore de matchs. Continuez à swiper !</p>
                </div>
              )}
            </div>
          </div>
        );

      case 'likes':
        return (
          <div style={{ overflowY: 'auto', height: '100%', background: '#f5f7fb' }}>
            <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px', background: '#fff', borderBottom: '1px solid #f0f0f0' }}>
              <button onClick={() => setActiveMobileTab('moi')} style={{ background: 'none', border: 'none', color: '#ff4d6d', fontWeight: 600, padding: '0 12px 0 0', cursor: 'pointer' }}>
                <i className="fas fa-chevron-left me-1"></i>Retour
              </button>
              <span style={{ fontWeight: 700, fontSize: '1rem' }}>Qui vous a aimé</span>
            </div>
            <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {likesList.length > 0 ? likesList.map(p => (
                <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '12px', background: '#fff', borderRadius: '14px', padding: '12px 14px', boxShadow: '0 2px 6px rgba(0,0,0,0.05)' }}>
                  <img src={p.photo || getProfilePhotoUrl(null)} alt={p.first_name} style={{ width: '50px', height: '50px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 600, color: '#1a1a1a' }}>{p.first_name}</div>
                    {p.age && <div style={{ fontSize: '0.78rem', color: '#8e8e93' }}>{p.age} ans</div>}
                  </div>
                  <button
                    onClick={() => openLikeModal(p)}
                    style={{ background: '#8B30C9', color: '#fff', border: 'none', borderRadius: '20px', padding: '7px 14px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', flexShrink: 0 }}
                  >
                    Voir
                  </button>
                </div>
              )) : (
                <div style={{ textAlign: 'center', padding: '40px 20px', color: '#8e8e93' }}>
                  <i className="fas fa-star" style={{ fontSize: '2.5rem', marginBottom: '12px', display: 'block', color: '#8B30C9' }}></i>
                  <p style={{ margin: 0 }}>Pas encore de j'aime reçus.</p>
                </div>
              )}
            </div>
          </div>
        );

      default: // 'center' — discover
        return requiresProfileCompletionBlock ? (
          <div style={{ height: '100%', overflow: 'hidden', minHeight: 0, background: '#000' }}>
            <CenterBlock
              profilesLoading={profilesLoading}
              apiError={apiError}
              profiles={profiles}
              profileIndex={profileIndex}
              currentProfile={currentProfile}
              getCurrentPhotoUrl={getCurrentPhotoUrl}
              openPhotoModal={openPhotoModal}
              getCurrentProfilePhotos={getCurrentProfilePhotos}
              currentPhotoIndex={currentPhotoIndex}
              setCurrentPhotoIndex={setCurrentPhotoIndex}
              goToPrevPhoto={goToPrevPhoto}
              goToNextPhoto={goToNextPhoto}
              isPhotoAnimating={isPhotoAnimating}
              isMatched={isMatched}
              isLiked={isLiked}
              goToProfile={goToProfile}
              handlePass={handlePass}
              handleLike={handleLike}
              handleUnmatch={handleUnmatch}
              isAnimating={isAnimating}
              goToMessenger={goToMessenger}
              goToMyProfile={goToMyProfile}
              setMatchedProfile={setMatchedProfile}
              setMatchModalOpen={setMatchModalOpen}
              openReportModal={openReportModal}
              handleBlock={handleBlock}
              centerCardStyle={centerCardStyle}
              reloadProfiles={reloadProfiles}
              swipeLimits={swipeLimits}
              user={user}
            />
          </div>
        ) : (
          <div style={{ height: '100%', overflowY: 'auto', background: '#f5f7fb' }}>
            <DiscoveryGrid
              profiles={profiles}
              profilesLoading={profilesLoading}
              isLoadingMore={isLoadingMore}
              hasMore={hasMoreProfiles}
              onLoadMore={handleLoadMore}
              onRefresh={reloadProfiles}
              user={user}
              windowWidth={windowWidth}
              resetHours={discoveryResetHours}
              deckSize={discoveryDeckSize}
            />
          </div>
        );
    }
  };
  
  if (loading) {
    return (
      <div className="d-flex justify-content-center align-items-center" style={{ height: "100vh" }}>
        <div className="spinner-border text-primary" role="status" />
      </div>
    );
  }
  
  return (
    <>
      <DashboardNavbar user={user} navRef={dashboardNavbarRef} />
      <div
        className="dashboard-container"
        style={{
          height: windowWidth < 992
            ? (mobileLayout.containerHeight ? `${mobileLayout.containerHeight}px` : 'calc(100dvh - 64px)')
            : 'calc(100dvh - 72px)',
          overflow: 'hidden',
          position: 'relative',
          margin: 0,
          padding: 0,
        }}
      >
        {user ? (
          <>
            {/* Desktop Layout */}
            <div className={`${windowWidth < 992 ? 'd-none' : 'd-block'}`} style={{ height: '100%', overflow: 'auto' }}>
              <div className={`${windowWidth >= 1200 ? 'container' : 'container-fluid'} h-100 py-3`}>
                <div className="row g-3 h-100">
                  <div className="col-lg-3 col-md-4 h-100">
                    <LeftBlock
                      user={user}
                      goToMyProfile={goToMyProfile}
                      conversations={conversations}
                    />
                  </div>
                  <div className="col-lg-6 col-md-8 h-100" style={{ overflowY: requiresProfileCompletionBlock ? 'hidden' : 'auto' }}>
                    {requiresProfileCompletionBlock ? (
                      <CenterBlock
                        profilesLoading={profilesLoading}
                        apiError={apiError}
                        profiles={profiles}
                        profileIndex={profileIndex}
                        currentProfile={currentProfile}
                        getCurrentPhotoUrl={getCurrentPhotoUrl}
                        openPhotoModal={openPhotoModal}
                        getCurrentProfilePhotos={getCurrentProfilePhotos}
                        currentPhotoIndex={currentPhotoIndex}
                        setCurrentPhotoIndex={setCurrentPhotoIndex}
                        goToPrevPhoto={goToPrevPhoto}
                        goToNextPhoto={goToNextPhoto}
                        isPhotoAnimating={isPhotoAnimating}
                        isMatched={isMatched}
                        isLiked={isLiked}
                        goToProfile={goToProfile}
                        handlePass={handlePass}
                        handleLike={handleLike}
                        handleUnmatch={handleUnmatch}
                        isAnimating={isAnimating}
                        goToMessenger={goToMessenger}
                        goToMyProfile={goToMyProfile}
                        setMatchedProfile={setMatchedProfile}
                        setMatchModalOpen={setMatchModalOpen}
                        openReportModal={openReportModal}
                        handleBlock={handleBlock}
                        centerCardStyle={centerCardStyle}
                        reloadProfiles={reloadProfiles}
                        swipeLimits={swipeLimits}
                        user={user}
                      />
                    ) : (
                      <DiscoveryGrid
                        profiles={profiles}
                        profilesLoading={profilesLoading}
                        isLoadingMore={isLoadingMore}
                        hasMore={hasMoreProfiles}
                        onLoadMore={handleLoadMore}
                        onRefresh={reloadProfiles}
                        user={user}
                        windowWidth={windowWidth}
                        resetHours={discoveryResetHours}
                        deckSize={discoveryDeckSize}
                      />
                    )}
                  </div>
                  <div className="col-lg-3 d-none d-lg-block h-100">
                    <RightBlock
                      currentProfile={currentProfile}
                      isMatched={isMatched}
                      isLiked={isLiked}
                      goToProfile={goToProfile}
                      goToMessenger={goToMessenger}
                      handleUnmatch={handleUnmatch}
                      handlePass={handlePass}
                      handleLike={handleLike}
                      handleCoeur={handleCoeur}
                      coeurLimits={coeurLimits}
                      openReportModal={openReportModal}
                      handleBlock={handleBlock}
                    />
                  </div>
                </div>
              </div>
            </div>
            
            {/* Mobile Layout */}
            <div className={`${windowWidth < 992 ? 'd-block' : 'd-none'}`} style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0, background: (activeMobileTab === 'center' && requiresProfileCompletionBlock) ? '#000' : 'transparent' }}>
              <div
                style={{
                  height: mobileLayout.contentHeight ? `${mobileLayout.contentHeight}px` : `calc(100% - ${MOBILE_BOTTOM_NAV_HEIGHT}px - env(safe-area-inset-bottom, 0px))`,
                  overflow: 'hidden',
                  minHeight: 0,
                  background: (activeMobileTab === 'center' && requiresProfileCompletionBlock) ? '#000' : 'transparent',
                }}
              >
                {renderMobileContent()}
              </div>
            </div>
            {windowWidth < 992 && (
              <MobileBottomNav
                navRef={mobileBottomNavRef}
                user={user}
                activeMobileTab={activeMobileTab}
                setActiveMobileTab={setActiveMobileTab}
                matchesList={matchesList}
                conversations={conversations}
                getProfilePhotoUrl={getProfilePhotoUrl}
                t={t}
                requiresProfileCompletionBlock={requiresProfileCompletionBlock}
              />
            )}
            
            <Modals
              user={user}
              likeModalOpen={likeModalOpen}
              closeLikeModal={closeLikeModal}
              selectedLike={selectedLike}
              openPhotoModal={openPhotoModal}
              isMatched={isMatched}
              goToProfile={goToProfile}
              goToMessenger={goToMessenger}
              handleUnlikeFromModal={handleUnlikeFromModal}
              handleBlock={handleBlock}
              openReportModal={openReportModal}
              handlePassFromLikeModal={closeLikeModal}
              handleLikeBack={handleLikeBack}
              matchModalOpen={matchModalOpen}
              closeMatchModal={closeMatchModal}
              matchedProfile={matchedProfile}
              handleUnmatch={handleUnmatch}
              unblockModalOpen={unblockModalOpen}
              closeUnblockModal={closeUnblockModal}
              selectedBlocked={selectedBlocked}
              handleUnblock={handleUnblock}
              photoModalOpen={photoModalOpen}
              closePhotoModal={closePhotoModal}
              modalPhotos={modalPhotos}
              modalPhotoIndex={modalPhotoIndex}
              setModalPhotoIndex={setModalPhotoIndex}
              selectedPhoto={selectedPhoto}
              setSelectedPhoto={setSelectedPhoto}
              reportModalOpen={reportModalOpen}
              closeReportModal={closeReportModal}
              userToReport={userToReport}
            />

            {celebrationProfile && (
              <MatchCelebration
                matchedProfile={celebrationProfile}
                conversationId={celebrationConvId}
                onDismiss={() => {
                  setCelebrationProfile(null);
                  setCelebrationConvId(null);
                  document.body.style.overflow = '';
                }}
              />
            )}
          </>
        ) : (
          <div className="d-flex justify-content-center align-items-center" style={{ height: "100%" }}>
            <p className="text-secondary">Impossible de charger les données utilisateur.</p>
          </div>
        )}
      </div>
      <style>{`
        :root {
          --primary: #ff4d6d;
          --primary-dark: #e63946;
          --bg-light: #f8f9fa;
          --card-radius: 28px;
          --shadow-sm: 0 4px 12px rgba(0, 0, 0, 0.05);
          --shadow-md: 0 8px 24px rgba(0, 0, 0, 0.1);
        }
        .dashboard-desktop {
          background: #f5f7fb;
          padding: 1rem;
          min-height: 100%;
        }
        .scrollable-card {
          background: white;
          border-radius: 24px;
          box-shadow: var(--shadow-sm);
          transition: all 0.2s ease;
          height: 100%;
          overflow-y: auto;
        }
        .center-card {
          background: white;
          border-radius: 32px;
          overflow: hidden;
          box-shadow: var(--shadow-md);
          transition: transform 0.25s cubic-bezier(0.2, 0.8, 0.4, 1);
        }
        .mobile-bottom-nav {
          position: fixed;
          bottom: 0;
          left: 0;
          right: 0;
          height: calc(${MOBILE_BOTTOM_NAV_HEIGHT}px + env(safe-area-inset-bottom, 0px));
          box-sizing: border-box;
          background: rgba(255, 255, 255, 0.98);
          backdrop-filter: blur(20px);
          border-top: 0.5px solid rgba(0, 0, 0, 0.08);
          padding: 10px 12px calc(10px + env(safe-area-inset-bottom, 0px));
          display: flex;
          justify-content: space-around;
          align-items: center;
          z-index: 1000;
        }
        .nav-item {
          flex: 1;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 6px;
          font-size: 12px;
          font-weight: 500;
          color: #8e8e93;
          background: none;
          border: none;
          padding: 8px 0;
          transition: all 0.2s ease;
          border-radius: 12px;
          min-height: 56px;
        }
        .nav-item.active {
          color: var(--primary);
        }
        .nav-icon {
          font-size: 22px;
          margin-bottom: 2px;
        }
        .nav-item span:last-child {
          font-size: 11px;
          letter-spacing: 0.3px;
        }
        .avatar-row {
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
          margin-top: 12px;
        }
        .avatar-circle {
          width: 52px;
          height: 52px;
          border-radius: 50%;
          object-fit: cover;
          border: 2px solid white;
          box-shadow: 0 2px 8px rgba(0,0,0,0.1);
          transition: transform 0.2s;
          cursor: pointer;
        }
        .avatar-circle:hover {
          transform: scale(1.05);
        }
        .photo-indicators {
          position: absolute;
          bottom: 16px;
          left: 0;
          right: 0;
          display: flex;
          justify-content: center;
          gap: 8px;
          z-index: 2;
        }
        .photo-dot {
          width: 6px;
          height: 6px;
          border-radius: 3px;
          background: rgba(255,255,255,0.5);
          transition: all 0.2s;
        }
        .photo-dot.active {
          width: 20px;
          background: white;
        }
        .photo-nav-arrow {
          position: absolute;
          top: 50%;
          transform: translateY(-50%);
          background: rgba(0,0,0,0.5);
          backdrop-filter: blur(4px);
          border: none;
          width: 40px;
          height: 40px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          z-index: 20;
          transition: all 0.2s ease;
          color: white;
          font-size: 18px;
        }
        .photo-nav-arrow:hover {
          background: rgba(0,0,0,0.7);
          transform: translateY(-50%) scale(1.05);
        }
        .photo-nav-arrow.left { left: 12px; }
        .photo-nav-arrow.right { right: 12px; }
        .photo-counter {
          position: absolute;
          top: 16px;
          right: 16px;
          background: rgba(0,0,0,0.6);
          backdrop-filter: blur(4px);
          color: white;
          padding: 4px 10px;
          border-radius: 20px;
          font-size: 12px;
          font-weight: 500;
          z-index: 20;
        }
        .round-action-btn {
          width: 56px;
          height: 56px;
          border-radius: 50%;
          transition: transform 0.2s;
        }
        .round-action-btn:hover {
          transform: scale(1.08);
        }
        @media (max-width: 768px) {
          .dashboard-desktop {
            padding: 0;
          }
          .scrollable-card, .center-card {
            border-radius: 0;
            box-shadow: none;
          }
          .avatar-circle {
            width: 48px;
            height: 48px;
          }
          .round-action-btn {
            width: 48px;
            height: 48px;
          }
          .mobile-bottom-nav {
            padding: 8px 10px calc(8px + env(safe-area-inset-bottom, 0px));
          }
          .nav-icon {
            font-size: 20px;
          }
          .nav-item span:last-child {
            font-size: 10px;
          }
          .photo-nav-arrow {
            width: 36px;
            height: 36px;
            font-size: 14px;
          }
          .photo-counter {
            top: 12px;
            right: 12px;
            font-size: 10px;
            padding: 3px 8px;
          }
        }
      `}</style>
    </>
  );
}

// Internal components for mobile bottom nav
const MobileBottomNav = ({ navRef, user, activeMobileTab, setActiveMobileTab, matchesList, conversations, getProfilePhotoUrl, t, requiresProfileCompletionBlock }) => {
  const convUserIds = new Set((conversations || []).map(c => c.other_user?.id).filter(Boolean));
  const unmessagedCount = (matchesList || []).filter(m => !convUserIds.has(m.id)).length;
  const unreadCount = (conversations || []).reduce((sum, c) => sum + (c.unread_count || 0), 0);
  const conversationsBadge = unmessagedCount + unreadCount;

  const isMoiActive = ['moi', 'blocks', 'passed', 'matches', 'likes'].includes(activeMobileTab);
  const isConvActive = activeMobileTab === 'conversations';

  if (requiresProfileCompletionBlock) {
    return (
      <div ref={navRef} className="mobile-bottom-nav">
        <button onClick={() => setActiveMobileTab('center')} className={`nav-item ${activeMobileTab === 'center' ? 'active' : ''}`}>
          <i className="fas fa-compass nav-icon"></i>
          <span>{t("dashboard.nav.discover")}</span>
        </button>
        <button onClick={() => setActiveMobileTab('moi')} className={`nav-item ${isMoiActive ? 'active' : ''}`}>
          <img src={getProfilePhotoUrl(user?.profile_photo)} alt="profile" className="rounded-circle" style={{ width: '24px', height: '24px', objectFit: 'cover' }} />
          <span>Moi</span>
        </button>
      </div>
    );
  }

  return (
    <div ref={navRef} className="mobile-bottom-nav">
      <button onClick={() => setActiveMobileTab('center')} className={`nav-item ${activeMobileTab === 'center' ? 'active' : ''}`}>
        <i className="fas fa-compass nav-icon"></i>
        <span>{t("dashboard.nav.discover")}</span>
      </button>
      <button
        onClick={() => setActiveMobileTab('conversations')}
        className={`nav-item ${isConvActive ? 'active' : ''}`}
        style={{ position: 'relative' }}
      >
        <i className="fas fa-comments nav-icon"></i>
        {conversationsBadge > 0 && (
          <span className="badge bg-danger rounded-pill" style={{ position: 'absolute', top: 0, right: '18%', fontSize: '10px', padding: '2px 5px', minWidth: '16px' }}>
            {conversationsBadge > 99 ? '99+' : conversationsBadge}
          </span>
        )}
        <span>Conversations</span>
      </button>
      <button onClick={() => setActiveMobileTab('moi')} className={`nav-item ${isMoiActive ? 'active' : ''}`}>
        <img src={getProfilePhotoUrl(user?.profile_photo)} alt="profile" className="rounded-circle" style={{ width: '24px', height: '24px', objectFit: 'cover' }} />
        <span>Moi</span>
      </button>
    </div>
  );
};

// Reusable components
const AvatarRow = ({ items, onClickAvatar }) => (
  <div className="avatar-row">
    {items.slice(0, 8).map((p) => {
      const displayName = p.first_name && p.last_name ? `${p.first_name} ${p.last_name}` : p.first_name || p.last_name || "";
      return (
        <button key={p.id} type="button" className="p-0 border-0 bg-transparent" onClick={() => onClickAvatar?.(p)} aria-label={displayName || "Ouvrir le profil"}>
          <img src={p.photo || "https://via.placeholder.com/52"} alt={displayName || "Utilisateur"} className="avatar-circle" />
        </button>
      );
    })}
    {items.length > 8 && <span className="badge bg-light text-dark rounded-pill px-3 py-2">+{items.length - 8}</span>}
  </div>
);

const SectionCard = ({ title, count, children }) => (
  <div className="p-3 mt-3" style={{ borderRadius: "20px", background: "linear-gradient(145deg, #ffffff, #f8f9fa)", boxShadow: "0 2px 8px rgba(0,0,0,0.02)" }}>
    <div className="d-flex justify-content-between align-items-center mb-2">
      <span className="fw-semibold" style={{ fontSize: "0.95rem", color: "#2c3e50" }}>{title}</span>
      <span className="badge rounded-pill" style={{ background: "#e9ecef", color: "#495057", padding: "6px 12px" }}>{count}</span>
    </div>
    {children}
  </div>
);
