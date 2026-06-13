const { createApp, ref, onMounted, computed } = Vue;

const API_BASE = 'http://localhost:3901/api';

createApp({
  setup() {
    const isLoggedIn = ref(false);
    const user = ref(null);
    const token = ref(null);

    const loginForm = ref({ username: '', password: '' });
    const loginLoading = ref(false);
    const loginError = ref('');

    const dreams = ref([]);
    const randomDream = ref(null);
    const monthlyStats = ref({ count: 0, avgLucidity: 0 });

    const now = new Date();
    const selectedYear = ref(now.getFullYear());
    const selectedMonth = ref(now.getMonth() + 1);
    const yearOptions = computed(() => {
      const current = new Date().getFullYear();
      const years = [];
      for (let y = current - 5; y <= current; y++) {
        years.push(y);
      }
      return years;
    });

    const newDream = ref({
      content: '',
      lucidity: 3,
      date: new Date().toISOString().split('T')[0]
    });

    const isPlaying = ref(false);
    let audioContext = null;
    let noiseNode = null;
    let gainNode = null;

    const currentPage = ref('home');
    const clues = ref([]);
    const clueFilter = ref('');
    const showClueModal = ref(false);
    const selectedClueText = ref('');
    const newClueStatus = ref('待发展');
    let selectedDreamForClue = null;

    const filteredClues = computed(() => {
      if (!clueFilter.value) return clues.value;
      return clues.value.filter(c => c.status === clueFilter.value);
    });

    function dreamClues(dreamId) {
      return clues.value.filter(c => c.dreamId === dreamId);
    }

    function getToken() {
      return localStorage.getItem('dream_token');
    }

    function saveToken(t) {
      localStorage.setItem('dream_token', t);
      token.value = t;
    }

    function clearToken() {
      localStorage.removeItem('dream_token');
      token.value = null;
    }

    function saveUser(u) {
      localStorage.setItem('dream_user', JSON.stringify(u));
      user.value = u;
    }

    function loadUser() {
      const saved = localStorage.getItem('dream_user');
      if (saved) {
        user.value = JSON.parse(saved);
        isLoggedIn.value = true;
      }
    }

    async function apiRequest(url, options = {}) {
      const headers = { 'Content-Type': 'application/json', ...options.headers };
      const t = getToken();
      if (t) {
        headers['Authorization'] = `Bearer ${t}`;
      }

      const response = await fetch(`${API_BASE}${url}`, {
        ...options,
        headers
      });

      if (response.status === 401 || response.status === 403) {
        clearToken();
        isLoggedIn.value = false;
        user.value = null;
        throw new Error('未登录');
      }

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || '请求失败');
      }
      return data;
    }

    async function handleLogin() {
      if (!loginForm.value.username || !loginForm.value.password) {
        loginError.value = '请输入用户名和密码';
        return;
      }

      loginLoading.value = true;
      loginError.value = '';

      try {
        const data = await apiRequest('/login', {
          method: 'POST',
          body: JSON.stringify(loginForm.value)
        });

        saveToken(data.token);
        saveUser(data.user);
        isLoggedIn.value = true;
        loadData();
      } catch (e) {
        loginError.value = e.message;
      } finally {
        loginLoading.value = false;
      }
    }

    function handleLogout() {
      clearToken();
      stopWhiteNoise();
      isLoggedIn.value = false;
      user.value = null;
      dreams.value = [];
      randomDream.value = null;
      clues.value = [];
      currentPage.value = 'home';
    }

    async function fetchDreams() {
      try {
        const data = await apiRequest('/dreams');
        dreams.value = data;
      } catch (e) {
        console.error('获取梦境列表失败', e);
      }
    }

    async function fetchRandomDream() {
      try {
        const data = await apiRequest('/dreams/random');
        randomDream.value = data;
        if (!isPlaying.value) {
          startWhiteNoise();
          setTimeout(() => {
            stopWhiteNoise();
          }, 12000);
        }
      } catch (e) {
        alert(e.message);
      }
    }

    async function fetchMonthlyStats() {
      try {
        const data = await apiRequest(`/stats/monthly?year=${selectedYear.value}&month=${selectedMonth.value}`);
        monthlyStats.value = data;
      } catch (e) {
        console.error('获取月度统计失败', e);
      }
    }

    function onMonthChange() {
      fetchMonthlyStats();
    }

    async function addDream() {
      if (!newDream.value.content.trim()) {
        alert('请输入梦境内容');
        return;
      }

      try {
        await apiRequest('/dreams', {
          method: 'POST',
          body: JSON.stringify(newDream.value)
        });

        newDream.value = {
          content: '',
          lucidity: 3,
          date: new Date().toISOString().split('T')[0]
        };

        loadData();
      } catch (e) {
        alert(e.message);
      }
    }

    async function fetchClues() {
      try {
        const query = clueFilter.value ? `?status=${clueFilter.value}` : '';
        const data = await apiRequest(`/clues${query}`);
        clues.value = data;
      } catch (e) {
        console.error('获取线索失败', e);
      }
    }

    function onDreamTextSelect(dream, event) {
      const selection = window.getSelection();
      const text = selection.toString().trim();
      if (text.length > 0) {
        selectedClueText.value = text;
        selectedDreamForClue = dream;
        newClueStatus.value = '待发展';
        showClueModal.value = true;
      }
    }

    async function confirmAddClue() {
      if (!selectedDreamForClue || !selectedClueText.value.trim()) return;

      try {
        await apiRequest('/clues', {
          method: 'POST',
          body: JSON.stringify({
            text: selectedClueText.value.trim(),
            dreamId: selectedDreamForClue.id,
            dreamDate: selectedDreamForClue.date,
            status: newClueStatus.value
          })
        });

        showClueModal.value = false;
        selectedClueText.value = '';
        selectedDreamForClue = null;
        window.getSelection().removeAllRanges();
        fetchClues();
      } catch (e) {
        alert(e.message);
      }
    }

    async function updateClueStatus(clueId, status) {
      try {
        await apiRequest(`/clues/${clueId}`, {
          method: 'PUT',
          body: JSON.stringify({ status })
        });
        fetchClues();
      } catch (e) {
        alert(e.message);
      }
    }

    async function deleteClue(clueId) {
      if (!confirm('确定删除此线索？')) return;
      try {
        await apiRequest(`/clues/${clueId}`, {
          method: 'DELETE'
        });
        fetchClues();
      } catch (e) {
        alert(e.message);
      }
    }

    function switchToClues() {
      currentPage.value = 'clues';
      fetchClues();
    }

    function loadData() {
      fetchDreams();
      fetchMonthlyStats();
      fetchClues();
    }

    function createWhiteNoise() {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      audioContext = new AudioContext();

      const bufferSize = 2 * audioContext.sampleRate;
      const noiseBuffer = audioContext.createBuffer(1, bufferSize, audioContext.sampleRate);
      const output = noiseBuffer.getChannelData(0);

      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      noiseNode = audioContext.createBufferSource();
      noiseNode.buffer = noiseBuffer;
      noiseNode.loop = true;

      gainNode = audioContext.createGain();
      gainNode.gain.value = 0.05;

      const filter = audioContext.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1000;

      noiseNode.connect(filter);
      filter.connect(gainNode);
      gainNode.connect(audioContext.destination);

      noiseNode.start();
    }

    function toggleWhiteNoise() {
      if (isPlaying.value) {
        stopWhiteNoise();
      } else {
        startWhiteNoise();
      }
    }

    function startWhiteNoise() {
      if (!audioContext) {
        createWhiteNoise();
      } else if (audioContext.state === 'suspended') {
        audioContext.resume();
      }
      if (gainNode) {
        gainNode.gain.setValueAtTime(0.05, audioContext.currentTime);
      }
      isPlaying.value = true;
    }

    function stopWhiteNoise() {
      if (gainNode && audioContext) {
        gainNode.gain.setValueAtTime(0, audioContext.currentTime);
      }
      isPlaying.value = false;
    }

    onMounted(() => {
      loadUser();
      if (isLoggedIn.value) {
        loadData();
      }
    });

    return {
      isLoggedIn,
      user,
      loginForm,
      loginLoading,
      loginError,
      handleLogin,
      handleLogout,
      dreams,
      randomDream,
      monthlyStats,
      newDream,
      fetchRandomDream,
      addDream,
      isPlaying,
      toggleWhiteNoise,
      selectedYear,
      selectedMonth,
      yearOptions,
      onMonthChange,
      currentPage,
      switchToClues,
      clues,
      clueFilter,
      filteredClues,
      dreamClues,
      fetchClues,
      showClueModal,
      selectedClueText,
      newClueStatus,
      onDreamTextSelect,
      confirmAddClue,
      updateClueStatus,
      deleteClue
    };
  }
}).mount('#app');
