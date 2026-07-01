// VARIABLE GLOBAL SHIFT UNTUK TRACKING PERUBAHAN
        let currentActiveShift = "";

        // --- TAMBAHKAN BARIS INI ---
        const tarifKwh = 996.74; 
        // ---------------------------
        
        // --- VARIABEL DIRECT LABOR (REAL-TIME PER DETIK) ---
        const gajiPerBulanDL = 5200000;
        const hariKerjaDL = 30;
        const jamKerjaDL = 8;
        // Gaji per detik = 5.200.000 / (30 hari * 8 jam * 3600 detik) = Rp 6.0185 / detik
        const tarifPerDetikDL = gajiPerBulanDL / (hariKerjaDL * jamKerjaDL * 3600); 

        // FUNGSI JAM REALTIME WIB
        function updateRealtimeClock() {
            let now = new Date();
            let options = { timeZone: 'Asia/Jakarta', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' };
            let timeString = now.toLocaleTimeString('id-ID', options) + " WIB";
            let clockEl = document.getElementById('realtime-clock');
            if(clockEl) clockEl.innerHTML = `<i class="fa-regular fa-clock"></i> ` + timeString;
        }

        function syncToGoogleSheets(actionName, dataObj) {
            const scriptURL = 'https://script.google.com/macros/s/AKfycbxEX_TzUJ1Qwbw-a9VgM95LJUrRlAqaKuVmkg4Qlwj8wqfoLBdS04J7KjDEh_LO5J3-/exec'; 
            
            const firebaseFolder = actionName === 'addLogbook' ? 'logbook_technician' : 'shift_handover';
            const firebaseUrl = `https://cmms-e41d0-default-rtdb.asia-southeast1.firebasedatabase.app/${firebaseFolder}.json`;

            fetch(firebaseUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(dataObj)
            }).then(() => console.log(`[FIREBASE] Sukses kirim data ke ${firebaseFolder}`))
              .catch(err => console.error('[FIREBASE ERROR]', err));

            const payload = { action: actionName, ...dataObj };

            if(scriptURL !== 'URL_WEB_APP_GOOGLE_SCRIPT_ANDA_DI_SINI') {
                fetch(scriptURL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'text/plain' },
                    body: JSON.stringify(payload)
                })
                .then(response => console.log(`[GOOGLE SHEETS] Sukses kirim action: ${actionName}`))
                .catch(error => console.error('[GOOGLE SHEETS ERROR]', error));
            } else {
                console.log("[GOOGLE SHEETS] Melewati proses kirim karena URL Script belum diatur.");
            }
        }
       
        let machineData = {};
        let currentMachine = "";

        let workOrders = { manual: [], preventive: [], predictive: [] };
        let currentWoTab = 'manual';

        let logbookData = [];
        let shoData = [];
        let scheduleDataList = [];

        // Variabel untuk menyimpan count breakdown maintenance otomatis
        let breakdownFreq = {};
        
        // --- TAMBAHAN: Variabel Global untuk Chart Tampilan ---
        let tampilanSpeedChartInstance;
        let tampilanDtChartInstance;
        // UBAHAN INTEGRASI INFLUX: Data dikosongkan diawal agar bisa diisi histori sampai ~900 data (15 menit)
        let tampilanTimeLabels = [];
        let tampilanSpeedData = [];
        // --------------------------------------------------------

        // --- TAMBAHAN FITUR: FETCH HISTORI DARI PC LOKAL INFLUXDB ---
        function fetchHistoryFromLocal(machineId) {
            fetch(`http://localhost:3000/api/read-sensor/${machineId}`)
            .then(res => res.json())
            .then(data => {
                if(data && data.length > 0) {
                    tampilanTimeLabels = data.map(d => {
                        let dt = new Date(d.time);
                        return dt.getHours().toString().padStart(2, '0') + ':' +
                               dt.getMinutes().toString().padStart(2, '0') + ':' +
                               dt.getSeconds().toString().padStart(2, '0');
                    });
                    tampilanSpeedData = data.map(d => d.speed);
                    if(tampilanSpeedChartInstance) {
                        tampilanSpeedChartInstance.data.labels = tampilanTimeLabels;
                        tampilanSpeedChartInstance.data.datasets[0].data = tampilanSpeedData;
                        tampilanSpeedChartInstance.update();
                    }
                } else {
                    tampilanTimeLabels = [];
                    tampilanSpeedData = [];
                    if(tampilanSpeedChartInstance) {
                        tampilanSpeedChartInstance.update();
                    }
                }
            }).catch(e => console.warn("Menunggu API Lokal InfluxDB menyala..."));
        }
        // -----------------------------------------------------------

        // --- TAMBAHAN FITUR: UNDUH HISTORI SPEED (CSV) DARI INFLUXDB ---
        function downloadSpeedHistory() {
            if (!currentMachine) {
                alert("Pilih mesin terlebih dahulu sebelum mengunduh data!");
                return;
            }

            // Meminta seluruh data histori dari API yang sama
            fetch(`http://localhost:3000/api/read-sensor/${currentMachine}`)
            .then(res => res.json())
            .then(data => {
                if (!data || data.length === 0) {
                    alert(`Tidak ada data histori kecepatan untuk mesin ${currentMachine}. Pastikan InfluxDB and API lokal berjalan.`);
                    return;
                }

                // UBAHAN: Siapkan header CSV dengan Shift dan Produk
                let csvContent = "data:text/csv;charset=utf-8,Waktu (Timestamp),Kecepatan Aktual (m/min),Shift Operasional,Nama Produk\r\n";

                // Loop setiap titik data lalu masukkan ke CSV
                data.forEach(item => {
                    let dt = new Date(item.time);
                    // Format waktu biar mudah dibaca di Excel: YYYY-MM-DD HH:mm:ss
                    let formattedTime = dt.getFullYear() + '-' + 
                                        String(dt.getMonth() + 1).padStart(2, '0') + '-' + 
                                        String(dt.getDate()).padStart(2, '0') + ' ' + 
                                        String(dt.getHours()).padStart(2, '0') + ':' + 
                                        String(dt.getMinutes()).padStart(2, '0') + ':' + 
                                        String(dt.getSeconds()).padStart(2, '0');
                    
                    // UBAHAN: Sisipkan Shift dan Produk (Gunakan "" agar aman jika ada spasi pada produk)
                    let row = `"${formattedTime}","${item.speed}","${item.shift || '-'}","${item.product || '-'}"`;
                    csvContent += row + "\r\n";
                });

                // Trigger Download File
                let encodedUri = encodeURI(csvContent);
                let link = document.createElement("a");
                link.setAttribute("href", encodedUri);
                
                let today = new Date();
                let fileName = `Histori_Speed_${currentMachine}_${today.toISOString().slice(0, 10)}.csv`;
                link.setAttribute("download", fileName);
                
                document.body.appendChild(link); 
                link.click();
                document.body.removeChild(link);
                
            }).catch(e => {
                console.error(e);
                alert("Gagal mengunduh data. Pastikan API Lokal InfluxDB menyala (node server.js).");
            });
        }
        // -----------------------------------------------------------


        // --- FIREBASE RTDB AUTO BREAKDOWN ---
        const firebaseUrlRT = 'https://cmms-e41d0-default-rtdb.asia-southeast1.firebasedatabase.app/speed_mesin.json'; 
        
        let realtimeDBData = {};
        let autoBreakdownState = {};
        let pendingAutoBd = { machineId: null, elapsedSec: 0 }; 

        // Array Global Untuk Menampung Semua Riwayat Breakdown
        let allBreakdownEvents = [];

        // Fetch Schedules & Breakdowns secara sinkron
        function fetchSchedulesFromFirebase() {
            fetch('https://cmms-e41d0-default-rtdb.asia-southeast1.firebasedatabase.app/schedules.json')
            .then(res => res.json())
            .then(data => {
                if (data) {
                    // Merubah object Object dari Firebase menjadi Array list kembali
                    scheduleDataList = Object.values(data);
                    
                    // [FITUR BARU] Otomatis set produk pertama kali web di-refresh (jika tidak ada data cache)
                    let today = new Date();
                    let tzOffset = today.getTimezoneOffset() * 60000;
                    let currentTglIso = (new Date(Date.now() - tzOffset)).toISOString().slice(0, 10);
                    
                    rawMachineList.forEach(id => {
                        let mData = machineData[id];
                        if(mData && mData.currentProduct.includes("IDLE")) {
                            let sched = scheduleDataList.find(s => s.mesin === id && s.tglFull === currentTglIso && s.shift === currentActiveShift);
                            if(sched) mData.currentProduct = sched.produk.trim();
                        }
                    });
                }
                // Setelah load schedule, panggil load breakdown agar bisa dijumlahkan ke schedule
                fetchBreakdownStatesFromFirebase();
            }).catch(e => {
                console.error("Error fetch schedules:", e);
                fetchBreakdownStatesFromFirebase();
            });
        }

        function fetchBreakdownStatesFromFirebase() {
            fetch('https://cmms-e41d0-default-rtdb.asia-southeast1.firebasedatabase.app/breakdown_events.json')
            .then(res => res.json())
            .then(data => {
                if (data) {
                    // Sorting berdasarkan waktu agar membaca riwayat mesin dengan benar
                    allBreakdownEvents = Object.values(data).sort((a,b) => a.timestamp - b.timestamp);
                    let latestState = {};
                    
                    // Reset nilai UI Dashboard sebelum dikalkulasi ulang
                    for(let mac in machineData) {
                        machineData[mac].breakdown.accumulated = { production: 0, maintenance: 0, ppic: 0 };
                    }

                    let todayIso = (new Date(Date.now() - (new Date().getTimezoneOffset() * 60000))).toISOString().slice(0, 10);

                    // Menyusun ulang status Timer dari event POST Firebase
                    allBreakdownEvents.forEach(ev => {
                        if (ev.type === 'START') {
                            latestState[ev.machine] = { isDown: true, startTime: ev.startTime };
                        } else if (ev.type === 'END') {
                            latestState[ev.machine] = { isDown: false, startTime: null };
                            
                            // Reconstruct data Dashboard KPI (Akumulasi untuk shift berjalan saja)
                            if (ev.date === todayIso && ev.shift === currentActiveShift && machineData[ev.machine]) {
                                if(ev.category) {
                                    machineData[ev.machine].breakdown.accumulated[ev.category] += ev.elapsedSec;
                                }
                            }
                        }
                    });

                    // Cek jika mesin mati dan web direfresh, timer tetap jalan dari titik mesin mulai mati
                    for (let mac in latestState) {
                        if (latestState[mac].isDown && machineData[mac]) {
                            autoBreakdownState[mac] = { isAutoDown: true, startTime: new Date(latestState[mac].startTime) };
                            machineData[mac].breakdown.isActive = true;
                            machineData[mac].breakdown.category = "AUTO-PENDING";
                            machineData[mac].breakdown.startTime = new Date(latestState[mac].startTime);
                            machineData[mac].currentProduct = "BREAKDOWN (AUTO)";
                        }
                    }
                    
                    updateBreakdownUI();
                    refreshDashboardUI();
                }
                // Panggil state Selektor "Pilih Run" setelah semua data lain siap
                fetchActiveRunsFromFirebase();
            }).catch(e => {
                console.error("Error fetch breakdowns:", e);
                fetchActiveRunsFromFirebase();
            });
        }

        // Fungsi untuk mengambil state "Pilih Run" dari Firebase
        function fetchActiveRunsFromFirebase() {
            fetch('https://cmms-e41d0-default-rtdb.asia-southeast1.firebasedatabase.app/active_runs.json')
            .then(res => res.json())
            .then(data => {
                if (data) {
                    let runs = Object.values(data).sort((a,b) => a.timestamp - b.timestamp);
                    runs.forEach(r => {
                        if(machineData[r.machine]) {
                            // Hanya update jika mesin tidak sedang dalam status Breakdown (AUTO)
                            if(machineData[r.machine].currentProduct !== "BREAKDOWN (AUTO)") {
                                machineData[r.machine].currentProduct = (r.product || "").trim();
                            } else {
                                machineData[r.machine].lastProductBeforeBd = (r.product || "").trim();
                            }
                        }
                    });
                }
                
                // Segarkan semua tabel UI agar radio button otomatis terpilih saat refresh
                refreshDashboardUI();
                if(document.getElementById('page-production').classList.contains('active')) renderProductionTable();
                if(document.getElementById('page-schedule').classList.contains('active')) renderScheduleTable();
                if(document.getElementById('page-tampilan').classList.contains('active')) {
                    updateTampilanUI();
                    // UBAHAN INTEGRASI INFLUX: Tarik histori jika halaman Tampilan Aktif
                    if (currentMachine) fetchHistoryFromLocal(currentMachine); 
                }
                if(document.getElementById('page-schedule-maintenance').classList.contains('active')) {
                    updateScheduleMaintenanceStats();
                    renderQualityTable();
                }
            }).catch(e => console.error("Error fetch active runs:", e));
        }

        // Fungsi fetch real-time
        function pollRealtimeData() {
            // 1. Fetch Speed untuk Auto-Breakdown & Dashboard
            fetch(firebaseUrlRT)
              .then(res => res.json())
              .then(data => {
                  if (!data) return;
                  
                  // UBAHAN INTEGRASI INFLUX: Variabel array penampung data bulk sensor
                  let bulkSensorData = [];
                  let today = new Date();
                  let tzOffset = today.getTimezoneOffset() * 60000;
                  let tglIso = (new Date(Date.now() - tzOffset)).toISOString().slice(0, 10);
                  let curShift = getCurrentShiftInfo();

                  // Membaca isi objek speed_mesin secara dinamis berdasarkan ID Mesin
                  for (let macId in data) {
                      let upperMacId = macId.toUpperCase();
                      let machineValue = data[macId];
                      let mData = machineData[upperMacId];
                      
                      if (machineValue !== null && machineValue !== undefined && mData) {
                          let speedNum = 0;
                          
                          // Mendukung format jika berupa objek {speed: X} atau angka langsung
                          if (typeof machineValue === 'object') {
                              if (machineValue.speed !== undefined) {
                                  speedNum = parseFloat(machineValue.speed);
                              } else if (machineValue.target_counter !== undefined) {
                                  speedNum = parseFloat(machineValue.target_counter);
                              }
                          } else {
                              speedNum = parseFloat(machineValue);
                          }
                          
                          if (!isNaN(speedNum)) {
                              realtimeDBData[upperMacId] = { speed: speedNum };
                              
                              // UBAHAN INTEGRASI INFLUX: Proses filter dan masukkan ke array bulk
                              let isIdle = mData.currentProduct.includes("IDLE") || mData.currentProduct.includes("BELUM ADA JADWAL");
                              let isBd = mData.currentProduct.includes("BREAKDOWN") || mData.breakdown.isActive;
                              let isScheduled = scheduleDataList.some(s => s.mesin === upperMacId && s.tglFull === tglIso && s.shift === curShift);

                              if (isScheduled && !isIdle && !isBd) {
                                  // UBAHAN: Selipkan curShift dan mData.currentProduct agar terkirim ke server InfluxDB
                                  bulkSensorData.push({
                                      machineId: upperMacId,
                                      speed: speedNum,
                                      shift: curShift,
                                      product: mData.currentProduct,
                                      temp: 0,
                                      current: 0,
                                      vibration: 0
                                  });
                              }
                          }
                      }
                  }
                  
                  // UBAHAN INTEGRASI INFLUX: Kirim Bulk Data ke API Lokal
                  if (bulkSensorData.length > 0) {
                      fetch('http://localhost:3000/api/write-sensor', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify(bulkSensorData)
                      }).catch(e => console.warn("API Lokal InfluxDB offline / Belum dinyalakan"));
              }

                  processAutoBreakdown();
              })
              .catch(e => console.warn("Menunggu koneksi RTDB Speed...", e));

            // 2. Fetch Actual Output KHUSUS (Ditarik terus agar sistem tambah-tambahan berjalan)
            let today = new Date();
            let tzOffset = today.getTimezoneOffset() * 60000;
            let tglIso = (new Date(Date.now() - tzOffset)).toISOString().slice(0, 10);
            let curShift = getCurrentShiftInfo();
            
            let activeScheduleMachines = [];
            scheduleDataList.forEach(d => {
                if (d.tglFull === tglIso && d.shift === curShift && !activeScheduleMachines.includes(d.mesin)) {
                    activeScheduleMachines.push(d.mesin);
                }
            });

            activeScheduleMachines.forEach(mac => {
                // MODIFIKASI TERINTEGRASI: Path fetch diarahkan ke parent actual_out_timbangan yang baru
                fetch(`https://cmms-e41d0-default-rtdb.asia-southeast1.firebasedatabase.app/actual_out_timbangan/${mac.toLowerCase()}.json`)
                .then(res => res.json())
                .then(data => {
                    if (data && data.total_ditimbang !== undefined) {
                        let currentRaw = parseFloat(data.total_ditimbang);
                        
                        if (!realtimeDBData[mac]) realtimeDBData[mac] = {};
                        realtimeDBData[mac].actual = currentRaw;

                        let mData = machineData[mac];
                        if (mData) {
                            if (mData.lastFB === undefined) {
                                // Init pertama kali memori FB
                                mData.lastFB = currentRaw;
                                
                                // Jika ada produk PERTAMA yang terlanjur di-add sebelum FB fetch, set nilainya ke FB
                                let activeFirstSched = scheduleDataList.find(s => s.isFirst && s.mesin === mac && s.tglFull === tglIso && s.shift === curShift);
                                if (activeFirstSched) {
                                    activeFirstSched.actual = currentRaw;
                                }
                            } else {
                                // SISTEM DELTA (TAMBAH-TAMBAHAN) DAN MIRRORING UNTUK PRODUK PERTAMA
                                let delta = currentRaw - mData.lastFB;
                                let activeSched = scheduleDataList.find(s => 
                                    s.tglFull === tglIso && 
                                    s.shift === curShift && 
                                    s.mesin === mac && 
                                    s.produk.trim() === mData.currentProduct.trim()
                                );
                                
                                if (activeSched) {
                                    // UBAHAN LOGIKA ACTUAL OUTPUT (BUG FIX): 
                                    // Produk Pertama -> Selalu cermin/mirror mutlak dari Firebase
                                    // Produk Kedua Dst -> Mulai dari 0, lalu tambah nilai selisih (delta)
                                    if (activeSched.isFirst) {
                                        activeSched.actual = currentRaw;
                                    } else if (delta > 0) {
                                        activeSched.actual += delta;
                                    }
                                }
                                // Update memori sistem dengan angka terbaru dari firebase
                                mData.lastFB = currentRaw;
                            }
                        }
                    }
                }).catch(e => {}); 
            });
        }

        function processAutoBreakdown() {
            for (let macId in realtimeDBData) {
                if (machineData[macId]) {
                    if(realtimeDBData[macId].speed === undefined || realtimeDBData[macId].speed === null) continue;

                    let speedVal = parseFloat(realtimeDBData[macId].speed);

                    if (!autoBreakdownState[macId]) {
                        autoBreakdownState[macId] = { isAutoDown: false, startTime: null };
                    }
                    let state = autoBreakdownState[macId];
                    let mData = machineData[macId];

                    // CEK JIKA MESIN SEDANG IDLE ATAU BELUM ADA JADWAL (Mencegah Breakdown palsu)
                    let isIdleStatus = mData.currentProduct.includes("IDLE") || mData.currentProduct.includes("BELUM ADA JADWAL");

                    if (speedVal < 20 && !state.isAutoDown && !isIdleStatus) {
                        state.isAutoDown = true;
                        state.startTime = new Date();

                        if (!mData.breakdown.isActive) {
                            mData.breakdown.isActive = true;
                            mData.breakdown.category = "AUTO-PENDING";
                            mData.breakdown.startTime = state.startTime;
                            
                            // [POST EVENT] Start Breakdown agar tercatat dan tidak hilang saat refresh
                            fetch('https://cmms-e41d0-default-rtdb.asia-southeast1.firebasedatabase.app/breakdown_events.json', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                    machine: macId,
                                    type: 'START',
                                    startTime: state.startTime.getTime(),
                                    timestamp: Date.now()
                                })
                            }).catch(e => console.error("Error post bd start:", e));

                            if(mData.currentProduct !== "IDLE / TIDAK PRODUKSI" && !mData.currentProduct.includes("BREAKDOWN")) {
                                mData.lastProductBeforeBd = mData.currentProduct.trim();
                            }

                            mData.currentProduct = "BREAKDOWN (AUTO)";
                            updateBreakdownUI();
                            refreshDashboardUI();
                            updateTampilanUI();
                        }
                    }
                    else if (speedVal >= 20 && state.isAutoDown) {
                        state.isAutoDown = false;

                        if (mData.breakdown.isActive && mData.breakdown.category === "AUTO-PENDING") {
                            let elapsedSec = Math.floor((new Date() - mData.breakdown.startTime) / 1000);
                            
                            pendingAutoBd.machineId = macId;
                            pendingAutoBd.elapsedSec = elapsedSec;

                            let m = Math.floor(elapsedSec / 60);
                            let s = elapsedSec % 60;
                            
                            document.getElementById('autoBdMessage').innerText = `Mesin ${macId} telah kembali beroperasi (Speed > 20).\nTotal Durasi Downtime tercatat: ${m} Menit ${s} Detik.\n\nSilakan tentukan Kategori Breakdown dari tombol di bawah:`;
                            
                            document.getElementById('autoBdModal').classList.add('active');
                        }
                    }
                }
            }
        }

        function saveAutoBreakdown(finalCategory) {
            let macId = pendingAutoBd.machineId;
            let elapsedSec = pendingAutoBd.elapsedSec;
            
            if(!macId) return;

            let mData = machineData[macId];
            let productBeforeBd = mData.lastProductBeforeBd ? mData.lastProductBeforeBd : "IDLE / TIDAK PRODUKSI";

            mData.breakdown.category = finalCategory;
            mData.breakdown.accumulated[finalCategory] += elapsedSec;

            if(finalCategory === 'maintenance') {
                if(breakdownFreq[macId] === undefined) breakdownFreq[macId] = 0;
                breakdownFreq[macId]++;
                let freqLabel = document.getElementById(`bd-count-${macId}`);
                if(freqLabel) freqLabel.innerText = breakdownFreq[macId] + 'x';
            }

            mData.breakdown.isActive = false;
            mData.breakdown.category = null;
            mData.breakdown.startTime = null;
            
            let today = new Date();
            let tzOffset = today.getTimezoneOffset() * 60000;
            let currentTglIso = (new Date(Date.now() - tzOffset)).toISOString().slice(0, 10);
            
            // Format Event END untuk Breakdown
            let newEvent = {
                machine: macId,
                type: 'END',
                category: finalCategory,
                elapsedSec: elapsedSec,
                product: productBeforeBd,
                date: currentTglIso,
                shift: currentActiveShift,
                timestamp: Date.now()
            };

            // Masukkan secara lokal agar UI berespon instan tanpa harus tunggu refresh
            allBreakdownEvents.push(newEvent);

            // Simpan log Breakdown ke Firebase
            fetch('https://cmms-e41d0-default-rtdb.asia-southeast1.firebasedatabase.app/breakdown_events.json', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(newEvent)
            }).catch(e => console.error("Error post bd end:", e));

            mData.currentProduct = productBeforeBd;

            updateBreakdownUI();
            refreshDashboardUI();
            updateTampilanUI();
            
            document.getElementById('autoBdModal').classList.remove('active');
            pendingAutoBd = { machineId: null, elapsedSec: 0 };
            
            alert(`Data Breakdown OTOMATIS berhasil disimpan pada kategori ${finalCategory.toUpperCase()}!`);
        }

        function toggleSidebar() {
            const sidebar = document.getElementById('sidebar');
            const overlay = document.getElementById('sidebarOverlay');
            sidebar.classList.toggle('show');
            overlay.classList.toggle('show');
        }

        function getCurrentShiftInfo() {
            let hour = new Date().getHours();
            if (hour >= 7 && hour < 15) return "Shift 1";
            if (hour >= 15 && hour < 23) return "Shift 2";
            return "Shift 3";
        }
        
        function getCurrentShiftLabel() {
            let shift = getCurrentShiftInfo();
            if (shift === "Shift 1") return "Shift 1 (07:00 - 15:00)";
            if (shift === "Shift 2") return "Shift 2 (15:00 - 23:00)";
            return "Shift 3 (23:00 - 07:00)";
        }

        function buildInitialMachineData() {
            rawMachineList.forEach(m => {
                let id = m.toUpperCase();
                let proc = [];
                let fullName = "Line " + id;
                
                breakdownFreq[id] = 0; 

                if (id.startsWith("NP") || id.startsWith("FC") || id.startsWith("TW")) {
                    proc = ['Unwinder', 'Emboss', 'Folding', 'Bandsaw'];
                    if (id.startsWith("NP")) fullName += " (Napkin)";
                    if (id.startsWith("FC")) fullName += " (Facial)";
                    if (id.startsWith("TW")) fullName += " (Towel)";
                } else if (id.startsWith("JRT") || id.startsWith("HRT")) {
                    proc = ['Unwinder', 'Emboss', 'Rewinder', 'Logsaw'];
                    if (id.startsWith("JRT")) fullName += " (Jumbo Roll)";
                    if (id.startsWith("HRT")) fullName += " (Hand Roll)";
                } else if (id.startsWith("TL")) {
                    proc = ['Unwinder', 'Emboss', 'Folding', 'Logsaw'];
                    fullName += " (Towel Line)";
                } else {
                    proc = ['Unwinder', 'Emboss', 'Main Process', 'Cutting'];
                }

                let charCodeSum = 0;
                for(let i=0; i<id.length; i++) charCodeSum += id.charCodeAt(i);
                let initialRunHours = (charCodeSum * 25) % 1050; 
                
                let randomProduct = "IDLE / BELUM ADA JADWAL"; 
                let powerKw = powerData[id] || (Math.random() * 20 + 30).toFixed(2);

                machineData[id] = { 
                    name: fullName, 
                    processes: proc,
                    runningHours: initialRunHours,
                    currentProduct: randomProduct,
                    lastProductBeforeBd: null,
                    powerKw: parseFloat(powerKw),
                    activeSecondsThisShift: 0, 
                    lastFB: undefined,
                    breakdown: {
                        isActive: false,
                        category: null,
                        startTime: null,
                        accumulated: { production: 0, maintenance: 0, ppic: 0 }
                    }
                };
            });
        }

        let bdChartInstance;

        function syncBreakdownMachine() {
            currentMachine = document.getElementById('bd-machine-select').value;
            if(document.getElementById('machine-select')) document.getElementById('machine-select').value = currentMachine;
            if(document.getElementById('tampilan-machine-select')) document.getElementById('tampilan-machine-select').value = currentMachine;
            refreshDashboardUI();
            updateBreakdownUI();
            updateTampilanUI();
        }
        
        function syncTampilanMachine() {
            currentMachine = document.getElementById('tampilan-machine-select').value;
            if(document.getElementById('machine-select')) document.getElementById('machine-select').value = currentMachine;
            if(document.getElementById('bd-machine-select')) document.getElementById('bd-machine-select').value = currentMachine;
            refreshDashboardUI();
            updateBreakdownUI();
            updateTampilanUI();
            
            // UBAHAN INTEGRASI INFLUX: Tarik histori lagi saat mesin diganti manual di dropdown Tampilan
            fetchHistoryFromLocal(currentMachine);
        }

        function updateBreakdownUI() {
            if(!document.getElementById('page-kpi-oee').classList.contains('active')) return;

            let mData = machineData[currentMachine];
            let bd = mData.breakdown;
            document.getElementById('bd-spesific-name').innerText = mData.name;

            let statusEl = document.getElementById('bd-status-indicator');
            if(bd.isActive) {
                statusEl.innerText = `STATUS: BREAKDOWN (${bd.category.toUpperCase()})`;
                statusEl.style.background = '#ef4444';
                statusEl.style.color = '#fff';
                document.getElementById('bd-timer').classList.add('blink');
            } else {
                statusEl.innerText = `STATUS: AMAN BEROPERASI`;
                statusEl.style.background = '#10b981';
                statusEl.style.color = '#fff';
                document.getElementById('bd-timer').classList.remove('blink');
                document.getElementById('bd-timer').innerText = "00:00:00";
            }

            let totalGlobalProd = 0, totalGlobalMaint = 0, totalGlobalPpic = 0;
            rawMachineList.forEach(id => {
                let m = machineData[id];
                totalGlobalProd += m.breakdown.accumulated.production;
                totalGlobalMaint += m.breakdown.accumulated.maintenance;
                totalGlobalPpic += m.breakdown.accumulated.ppic;
            });

            let gbProdM = (totalGlobalProd / 60).toFixed(1);
            let gbMaintM = (totalGlobalMaint / 60).toFixed(1);
            let gbPpicM = (totalGlobalPpic / 60).toFixed(1);

            document.getElementById('global-val-prod').innerText = `${gbProdM}`;
            document.getElementById('global-val-maint').innerText = `${gbMaintM}`;
            document.getElementById('global-val-ppic').innerText = `${gbPpicM}`;

            let mProd = (bd.accumulated.production / 60).toFixed(1);
            let mMaint = (bd.accumulated.maintenance / 60).toFixed(1);
            let mPpic = (bd.accumulated.ppic / 60).toFixed(1);

            document.getElementById('val-bd-prod').innerText = `${mProd} m`;
            document.getElementById('val-bd-maint').innerText = `${mMaint} m`;
            document.getElementById('val-bd-ppic').innerText = `${mPpic} m`;

            updateBreakdownChart(gbProdM, gbMaintM, gbPpicM);
        }

        setInterval(() => {
            let mData = machineData[currentMachine];
            if(mData && mData.breakdown.isActive) {
                let elapsedSec = Math.floor((Date.now() - mData.breakdown.startTime.getTime()) / 1000);
                let h = Math.floor(elapsedSec / 3600).toString().padStart(2, '0');
                let m = Math.floor((elapsedSec % 3600) / 60).toString().padStart(2, '0');
                let s = (elapsedSec % 60).toString().padStart(2, '0');
                
                if(document.getElementById('page-kpi-oee').classList.contains('active')) {
                    document.getElementById('bd-timer').innerText = `${h}:${m}:${s}`;
                }
            }
        }, 1000);

        function initBreakdownChart() {
            const ctx = document.getElementById('breakdownChart').getContext('2d');
            bdChartInstance = new Chart(ctx, {
                type: 'doughnut',
                data: {
                    labels: ['Production', 'Maintenance', 'PPIC'],
                    datasets: [{
                        data: [0, 0, 0],
                        backgroundColor: ['#3b82f6', '#ef4444', '#8b5cf6'],
                        borderWidth: 2
                    }]
                },
                options: {
                    responsive: true, maintainAspectRatio: false,
                    plugins: { legend: { position: 'right' } }
                }
            });
        }

        function updateBreakdownChart(prod, maint, ppic) {
            if(bdChartInstance) {
                bdChartInstance.data.datasets[0].data = [parseFloat(prod), parseFloat(maint), parseFloat(ppic)];
                bdChartInstance.update();
            }
        }

        function initTampilanCharts() {
            const ctxSpeed = document.getElementById('tampilanSpeedChart').getContext('2d');
            tampilanSpeedChartInstance = new Chart(ctxSpeed, {
                type: 'line',
                data: {
                    labels: tampilanTimeLabels,
                    datasets: [{
                        label: 'Speed Aktual (m/min)',
                        borderColor: '#10b981',
                        backgroundColor: 'rgba(16, 185, 129, 0.15)',
                        data: tampilanSpeedData,
                        tension: 0.4, fill: true, borderWidth: 3, pointRadius: 0
                    }]
                },
                options: {
                    responsive: true, maintainAspectRatio: false, animation: { duration: 0 },
                    plugins: { 
                        legend: { display: false },
                        // UBAHAN INTEGRASI INFLUX: Konfigurasi agar grafik bisa di-zoom dan di-pan
                        zoom: {
                            pan: { enabled: true, mode: 'x' },
                            zoom: { wheel: { enabled: true }, pinch: { enabled: true }, mode: 'x' }
                        }
                    },
                    scales: { y: { min: 0, grid: { borderDash: [5, 5] } }, x: { grid: { display: false } } }
                }
            });

            const ctxDt = document.getElementById('tampilanDtChart').getContext('2d');
            tampilanDtChartInstance = new Chart(ctxDt, {
                type: 'doughnut',
                data: {
                    labels: ['Production', 'Maintenance', 'PPIC'],
                    datasets: [{ data: [0, 0, 0], backgroundColor: ['#3b82f6', '#ef4444', '#8b5cf6'], borderWidth: 2 }]
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } }
            });
        }

      function updateTampilanUI() {
        if(!document.getElementById('page-tampilan').classList.contains('active') || !currentMachine) return;
        
        let mData = machineData[currentMachine];
        document.getElementById('tampilan-nama-mesin').innerText = mData.name;
        document.getElementById('tampilan-shift').innerText = getCurrentShiftLabel();
        
        let today = new Date();
        let tzOffset = today.getTimezoneOffset() * 60000;
        let currentTglIso = (new Date(Date.now() - tzOffset)).toISOString().slice(0, 10);
        
        // Cek jika sedang breakdown, gunakan produk terakhir sebelum breakdown
        let isCurrentlyBd = mData.currentProduct.includes("BREAKDOWN") || mData.breakdown.isActive;
        let productToCheck = isCurrentlyBd && mData.lastProductBeforeBd ? mData.lastProductBeforeBd : mData.currentProduct;

        // Pengamanan string match: Menggunakan TRIM di semua pengecekan
        let activeSched = scheduleDataList.find(s => 
            s.tglFull === currentTglIso && 
            s.shift === currentActiveShift && 
            s.mesin === currentMachine && 
            s.produk.trim() === productToCheck.trim()
        );

        if(activeSched) {
            document.getElementById('tampilan-produk').innerText = isCurrentlyBd ? `BREAKDOWN (${activeSched.produk})` : activeSched.produk;
        } else {
            document.getElementById('tampilan-produk').innerText = mData.currentProduct;
        }
        
        let isIdle = productToCheck.includes("IDLE") || productToCheck.includes("BELUM ADA JADWAL") || productToCheck === "";
        
        let schedWt = "-";
        let schedActual = "-";
        let schedAvgSpeed = "-";
        let schedEff = "0%";

        let schedDtMtc = "-";
        let schedDtProd = "-";
        let schedDtPpic = "-";
        
        if(!isIdle) {
            // 1. Ambil dari Master Data (dataProduksi.js) dengan TRIM
            if(typeof dataProduksi !== 'undefined') {
                let prodDetail = dataProduksi.find(item => item["NAMA MESIN"] === currentMachine && item["NAMA PRODUK"].trim() === productToCheck.trim());
                if(prodDetail) {
                    document.getElementById('tampilan-kode-mat').innerText = prodDetail["KODE MATERIAL FG NEW"] || "-";
                    document.getElementById('tampilan-target100').innerText = prodDetail["TARGET 100% (CRT)"] || "-";
                    let iSpeed = parseFloat(prodDetail["IDEAL SPEED"]);
                    document.getElementById('tampilan-ideal-speed').innerText = isNaN(iSpeed) ? "-" : iSpeed.toFixed(2) + " m/min";
                }
            }

            // 2. Ambil Data Realtime / Kalkulasi OEE dari scheduleDataList
            if(activeSched) {
                schedWt = activeSched.wt + " Min";
                schedActual = activeSched.actual + " Crt";
                schedEff = activeSched.eff; 

                schedDtMtc = (activeSched.dtMtc !== undefined ? activeSched.dtMtc : 0) + " Min";
                schedDtProd = (activeSched.dtProd !== undefined ? activeSched.dtProd : 0) + " Min";
                schedDtPpic = (activeSched.dtPpic !== undefined ? activeSched.dtPpic : 0) + " Min";

                if(activeSched.opTime > 0) {
                     let avgSpeed = (activeSched.actual / activeSched.opTime).toFixed(2);
                     schedAvgSpeed = avgSpeed + " Crt/Min";
                } else {
                     schedAvgSpeed = "0.00 Crt/Min";
                }
            }
            
            // Memasukkan hasil di atas ke dalam HTML
            document.getElementById('tampilan-wt').innerText = schedWt;
            document.getElementById('tampilan-actual').innerText = schedActual;
            document.getElementById('tampilan-avg-speed').innerText = schedAvgSpeed;
            document.getElementById('tampilan-eff').innerText = schedEff;

            document.getElementById('tampilan-dt-mtc').innerText = schedDtMtc;
            document.getElementById('tampilan-dt-prod').innerText = schedDtProd;
            document.getElementById('tampilan-dt-ppic').innerText = schedDtPpic;
        } else {
            resetTampilanOrder();
        }

        let dp = mData.breakdown.accumulated.production / 60;
        let dm = mData.breakdown.accumulated.maintenance / 60;
        let dppic = mData.breakdown.accumulated.ppic / 60;
        tampilanDtChartInstance.data.datasets[0].data = [dp, dm, dppic];
        tampilanDtChartInstance.update();
    }
        
      function resetTampilanOrder() {
    document.getElementById('tampilan-kode-mat').innerText = "-";
    document.getElementById('tampilan-target100').innerText = "-";
    document.getElementById('tampilan-ideal-speed').innerText = "-";
    document.getElementById('tampilan-wt').innerText = "-";
    document.getElementById('tampilan-actual').innerText = "-";
    document.getElementById('tampilan-avg-speed').innerText = "-";
    document.getElementById('tampilan-eff').innerText = "0%";

    // TAMBAHAN: Reset tampilan downtime per kategori
    document.getElementById('tampilan-dt-mtc').innerText = "-";
    document.getElementById('tampilan-dt-prod').innerText = "-";
    document.getElementById('tampilan-dt-ppic').innerText = "-";
}

        function getProcessRemainingLife(machineId, processName) {
            let charCodeSum = 0;
            let combined = machineId + processName;
            for(let i=0; i<combined.length; i++) charCodeSum += combined.charCodeAt(i);
            return (charCodeSum * 15) % 1000 + 1; 
        }

        function autoCheckWO() {
            let kritisKomponen = 0;
            let pmMesin = 0;

            rawMachineList.forEach(machineId => {
                let mData = machineData[machineId];
                let runHours = mData.runningHours;
                if (runHours >= 950) { 
                    pmMesin++;
                    let exists = workOrders.preventive.find(wo => wo.machine === machineId);
                    if (!exists) {
                        workOrders.preventive.push({
                            id: 'WO-PM-' + Math.floor(Math.random() * 9000 + 1000),
                            machine: machineId,
                            task: `[Jadwal PM] Mesin sudah beroperasi ${runHours} Jam. Lakukan revisi total / preventive maintenance keseluruhan.`,
                            status: 'Menunggu Eksekusi'
                        });
                    }
                }

                mData.processes.forEach(proc => {
                    let lifeHours = getProcessRemainingLife(machineId, proc);
                    if (lifeHours <= 50) { 
                        kritisKomponen++;
                        let exists = workOrders.predictive.find(wo => wo.machine === machineId && wo.process === proc);
                        if (!exists) {
                            workOrders.predictive.push({
                                id: 'WO-PD-' + Math.floor(Math.random() * 9000 + 1000),
                                machine: machineId,
                                process: proc,
                                task: `[AI Alert] Sisa umur prediksi komponen ${proc} tinggal ${lifeHours} Jam! Berisiko breakdown, jadwalkan pergantian part.`,
                                status: 'Menunggu Eksekusi'
                            });
                        }
                    }
                });
            });

            if(document.getElementById('kpi-pm')) document.getElementById('kpi-pm').innerText = pmMesin;
            if(document.getElementById('kpi-kritis')) document.getElementById('kpi-kritis').innerText = kritisKomponen;
            renderWoUI();
        }

        function setRunningProduct(index) {
            let dataJadwal = scheduleDataList[index];
            let mData = machineData[dataJadwal.mesin];

            if(!mData) return;

            if(mData.breakdown.isActive) {
                alert("Mesin sedang Breakdown! Selesaikan Breakdown di menu Downtime terlebih dahulu sebelum ganti produk.");
                renderScheduleTable(); 
                return;
            }

            mData.currentProduct = dataJadwal.produk.trim();

            // Simpan state Selektor "Pilih Run" ke Firebase
            fetch('https://cmms-e41d0-default-rtdb.asia-southeast1.firebasedatabase.app/active_runs.json', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    machine: dataJadwal.mesin,
                    product: dataJadwal.produk.trim(),
                    timestamp: Date.now()
                })
            }).catch(e => console.error(e));
            
            if(document.getElementById('page-production').classList.contains('active')) renderProductionTable();
            if(document.getElementById('page-dashboard').classList.contains('active')) refreshDashboardUI();
            if(document.getElementById('page-tampilan').classList.contains('active') && currentMachine === dataJadwal.mesin) {
                updateTampilanUI();
                fetchHistoryFromLocal(currentMachine); // UBAHAN: Tarik histori jika product direfresh
            }
            if(document.getElementById('page-schedule').classList.contains('active')) renderScheduleTable();
            if(document.getElementById('page-direct-labor') && document.getElementById('page-direct-labor').classList.contains('active')) renderDirectLaborTable();
        }

        setInterval(() => {
            let newShift = getCurrentShiftInfo();
            if(newShift !== currentActiveShift) {
                currentActiveShift = newShift;
                
                let today = new Date();
                let tzOffset = today.getTimezoneOffset() * 60000;
                let currentTglIso = (new Date(Date.now() - tzOffset)).toISOString().slice(0, 10);
                
                // [FITUR BARU] Otomatis assign produk dan reset timer saat ganti shift
                rawMachineList.forEach(id => {
                    if (machineData[id]) {
                        machineData[id].activeSecondsThisShift = 0;
                        machineData[id].breakdown.accumulated = { production: 0, maintenance: 0, ppic: 0 };
                        
                        let schedForShift = scheduleDataList.find(s => s.mesin === id && s.tglFull === currentTglIso && s.shift === currentActiveShift);
                        if(schedForShift) {
                            machineData[id].currentProduct = schedForShift.produk.trim();
                        } else {
                            machineData[id].currentProduct = "IDLE / BELUM ADA JADWAL";
                        }
                    }
                });
                
                updateBreakdownUI(); 
                refreshDashboardUI();
                if(document.getElementById('page-schedule').classList.contains('active')) renderScheduleTable();
            }

            let today = new Date();
            let tzOffset = today.getTimezoneOffset() * 60000;
            let currentTglIso = (new Date(Date.now() - tzOffset)).toISOString().slice(0, 10);

            rawMachineList.forEach(id => {
                let mData = machineData[id];
                let isRunning = !mData.currentProduct.includes("IDLE") && !mData.currentProduct.includes("BREAKDOWN");
                if(isRunning) {
                    mData.activeSecondsThisShift += 1; 
                }
            });

            let isSchedulePageActive = document.getElementById('page-schedule').classList.contains('active');
            let isQualityPageActive = document.getElementById('page-schedule-maintenance').classList.contains('active');
            let isTampilanActive = document.getElementById('page-tampilan').classList.contains('active');
            let needsRenderSchedule = false;

            if(scheduleDataList.length > 0) {
                scheduleDataList.forEach((d, index) => {

                    // Kalkulasi Akurat Breakdown ke Schedule dari Log Event
                    let sumProd = 0, sumMtc = 0, sumPpic = 0;
                    allBreakdownEvents.forEach(ev => {
                        let evProd = (ev.product || "").trim();
                        let dProd = (d.produk || "").trim();

                        if (ev.type === 'END' && ev.machine === d.mesin && ev.date === d.tglFull && ev.shift === d.shift) {
                            if (evProd === dProd) {
                                let eSec = parseInt(ev.elapsedSec) || 0;
                                let dtMins = Math.max(1, Math.ceil(eSec / 60)); 
                                
                                if (ev.category === 'production') sumProd += dtMins;
                                if (ev.category === 'maintenance') sumMtc += dtMins;
                                if (ev.category === 'ppic') sumPpic += dtMins;
                            }
                        }
                    });

                    d.dtProd = sumProd;
                    d.dtMtc = sumMtc;
                    d.dtPpic = sumPpic;

                    if (d.tglFull === currentTglIso && d.shift === currentActiveShift) {
                        let mac = d.mesin;
                        let mData = machineData[mac];
                        
                        // Perbandingan aman menggunakan trim
                        let isProductRunning = (mData.currentProduct.trim() === d.produk.trim());

                        let workingTime = d.wt;
                        let totalDtAll = d.dtMtc + d.dtPpic + d.dtProd;
                        let effMesin = d.t100 > 0 ? (d.actual / d.t100) * 100 : 0;
                        let percDtMtc = (d.dtMtc / workingTime) * 100;
                        let percDtAll = (totalDtAll / workingTime) * 100;
                        
                        let availTime = workingTime - d.dtMtc;
                        let availTimePerc = availTime / workingTime;
                        
                        let operatingTime = workingTime - totalDtAll;
                        let performance = operatingTime > 0 ? ((parseFloat(d.speed) * d.actual) / operatingTime) * 100 : 0;
                        let oee = (performance / 100) * availTimePerc * 100;

                        d.eff = effMesin.toFixed(2) + '%';
                        d.dtTotal = totalDtAll;
                        d.pDtMtc = percDtMtc.toFixed(2) + '%';
                        d.pDtAll = percDtAll.toFixed(2) + '%';
                        d.opTime = operatingTime;
                        d.availTime = availTime;
                        d.availMachine = (availTimePerc * 100).toFixed(2) + '%';
                        d.perf = performance.toFixed(2) + '%';
                        d.oee = oee.toFixed(2) + '%';

                        // Memastikan tabel tidak ter-render paksa setiap detik agar input angka teknisi aman
                        needsRenderSchedule = true;

                        if (isQualityPageActive && isProductRunning) {
                            let cellActual = document.getElementById(`qual-actual-val-${index}`);
                            if (cellActual && cellActual.innerText != d.actual) cellActual.innerText = d.actual;
                            
                            let accInput = document.getElementById(`qual-input-${index}`);
                            if(accInput && accInput.value) {
                                calculateQualityPercent(index, accInput.value);
                            }
                        }

                        // --- TAMBAHAN BARU: Update nilai pada tabel Schedule secara live tanpa render ulang tabel
                        if (isSchedulePageActive) {
                            let cellActual = document.getElementById(`sched-actual-${index}`);
                            if (cellActual) {
                                cellActual.innerText = d.actual;
                                document.getElementById(`sched-eff-${index}`).innerText = d.eff;
                                document.getElementById(`sched-dtprod-${index}`).innerText = d.dtProd;
                                document.getElementById(`sched-dtmtc-${index}`).innerText = d.dtMtc;
                                document.getElementById(`sched-dtppic-${index}`).innerText = d.dtPpic;
                                document.getElementById(`sched-dttotal-${index}`).innerText = d.dtTotal;
                                document.getElementById(`sched-pdtmtc-${index}`).innerText = d.pDtMtc;
                                document.getElementById(`sched-pdtall-${index}`).innerText = d.pDtAll;
                                document.getElementById(`sched-optime-${index}`).innerText = d.opTime;
                                document.getElementById(`sched-availtime-${index}`).innerText = d.availTime;
                                document.getElementById(`sched-availm-${index}`).innerText = d.availMachine;
                                document.getElementById(`sched-perf-${index}`).innerText = d.perf;
                                document.getElementById(`sched-oee-${index}`).innerText = d.oee;
                            }
                        }
                        // --- AKHIR TAMBAHAN ---
                    }
                });
            }

            // Mencegah Render setiap detik jika halamannya tidak aktif
            if(isSchedulePageActive) {
                // Biarkan saja tabelnya statis sampai user refresh atau klik, agar tidak mengganggu fokus click
                // renderScheduleTable() tidak dipanggil secara membabi-buta di sini
            } else if(document.getElementById('page-production').classList.contains('active')) {
                renderProductionTable();
            } else if(document.getElementById('page-electricity').classList.contains('active')) {
                renderElectricityTable();
            } else if(document.getElementById('page-direct-labor') && document.getElementById('page-direct-labor').classList.contains('active')) {
                renderDirectLaborTable();
            }

            if(isTampilanActive) {
                updateTampilanUI();
            }

        }, 1000);

        function formatTime(totalSeconds) {
            let h = Math.floor(totalSeconds / 3600);
            let m = Math.floor((totalSeconds % 3600) / 60);
            let s = totalSeconds % 60;
            return `${h}h ${m}m ${s}s`;
        }

        function formatRupiah(angka) {
            return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(angka);
        }

        // [FUNGSI BARU] Mengunduh data Schedule ke CSV dan Mereset Firebase (KOLOM ACC & QUALITY DIHAPUS)
        function exportAndClearSchedule() {
            if (scheduleDataList.length === 0) {
                alert("Tidak ada data jadwal untuk diunduh!");
                return;
            }

            if (!confirm("Apakah Anda yakin ingin mengunduh data OEE dan MENGHAPUS semua jadwal dari sistem? Pastikan Anda melakukan ini di akhir hari/periode.")) {
                return;
            }

            // 1. Buat isi file CSV
            let csvContent = "data:text/csv;charset=utf-8,";
            
            // Header CSV (Kolom ACC Produk & Quality dihapus 100%)
            let headers = [
                "Bulan", "Tanggal", "Shift", "Working Time (Menit)", "Nama Mesin", 
                "Nama Produk", "Lebar Jumbo", "Target 100% (CRT)", "Target 70% (CRT)", 
                "Actual Output (CRT)", "Eff Mesin", "Total DT Produksi", "Total DT MTC", 
                "Total DT PPIC", "Total Menit DT", "Down Time MTC (%)", "Downtime All (%)", 
                "Operating Time", "Availability Time", "Ideal Speed", "Availability Machine (%)", 
                "Performance", "OEE"
            ];
            csvContent += headers.join(",") + "\r\n";

            // Isi Data Baris
            scheduleDataList.forEach(d => {
                let row = [
                    `"${d.bulan}"`, `"${d.tgl}"`, `"${d.shift}"`, `"${d.wt}"`, `"${d.mesin}"`, 
                    `"${d.produk}"`, `"${d.lebar}"`, `"${d.t100}"`, `"${d.t70}"`, 
                    `"${d.actual}"`, `"${d.eff}"`, `"${d.dtProd}"`, `"${d.dtMtc}"`, 
                    `"${d.dtPpic}"`, `"${d.dtTotal}"`, `"${d.pDtMtc}"`, `"${d.pDtAll}"`, 
                    `"${d.opTime}"`, `"${d.availTime}"`, `"${d.speed}"`, `"${d.availMachine}"`, 
                    `"${d.perf}"`, `"${d.oee}"`
                ];
                csvContent += row.join(",") + "\r\n";
            });

            // 2. Trigger Download File
            let encodedUri = encodeURI(csvContent);
            let link = document.createElement("a");
            link.setAttribute("href", encodedUri);
            
            let today = new Date();
            let fileName = `Laporan_OEE_Schedule_${today.toISOString().slice(0, 10)}.csv`;
            link.setAttribute("download", fileName);
            
            document.body.appendChild(link); 
            link.click();
            document.body.removeChild(link);

            // 3. Hapus Data dari Memori Browser
            scheduleDataList = [];

            // 4. Hapus Data dari Firebase RTDB
            fetch('https://cmms-e41d0-default-rtdb.asia-southeast1.firebasedatabase.app/schedules.json', {
                method: 'DELETE'
            }).then(() => {
                alert("Data berhasil diunduh dan jadwal telah di-reset!");
                renderScheduleTable();
                updateScheduleMaintenanceStats();
                if(document.getElementById('page-schedule-maintenance').classList.contains('active')) renderQualityTable();
            }).catch(e => console.error("Error menghapus jadwal:", e));
        }

        function renderProductionTable() {
            const tbodyProd = document.getElementById('db-production-body');
            tbodyProd.innerHTML = '';
            document.getElementById('production-shift-display').innerText = getCurrentShiftLabel();

            rawMachineList.forEach(id => {
                let mData = machineData[id];
                let isIdleOrBd = mData.currentProduct.includes("IDLE") || mData.currentProduct.includes("BREAKDOWN");
                let badgeStyle = isIdleOrBd ? 'background-color: var(--danger); color: white;' : '';

                tbodyProd.innerHTML += `<tr>
                    <td><strong>${id}</strong></td>
                    <td>${mData.name}</td>
                    <td><span class="product-badge" style="${badgeStyle}">${mData.currentProduct}</span></td>
                    <td style="text-align: center;">
                        <button class="btn btn-outline" onclick="openProductionModal('${id}')"><i class="fa-solid fa-pen-to-square"></i> Set Produk</button>
                    </td>
                </tr>`;
            });
        }

        function renderElectricityTable() {
            const tbodyElec = document.getElementById('db-electricity-body');
            tbodyElec.innerHTML = '';
            
            let totalFactoryKwh = 0;
            let totalFactoryCost = 0;

            rawMachineList.forEach(id => {
                let mData = machineData[id];
                let isIdleOrBd = mData.currentProduct.includes("IDLE") || mData.currentProduct.includes("BREAKDOWN");
                
                let hoursActive = mData.activeSecondsThisShift / 3600;
                let estimatedKwh = mData.powerKw * hoursActive;
                totalFactoryKwh += estimatedKwh;

                let costMesin = estimatedKwh * tarifKwh;
                totalFactoryCost += costMesin;

                let statusLed = isIdleOrBd ? '<i class="fa-solid fa-circle" style="color:var(--danger); font-size:0.6em;"></i> Mati/Idle' : '<i class="fa-solid fa-circle" style="color:var(--success); font-size:0.6em;"></i> Menyala';

                tbodyElec.innerHTML += `<tr>
                    <td><strong>${id}</strong></td>
                    <td>${statusLed}</td>
                    <td>${mData.powerKw} kW</td>
                    <td style="text-align: center; font-family: monospace; font-size: 1.1em;">${formatTime(mData.activeSecondsThisShift)}</td>
                    <td style="text-align: center; color: var(--accent-color); font-weight: bold;">${estimatedKwh.toFixed(2)}</td>
                    <td style="text-align: right; color: var(--danger); font-weight: bold;">${formatRupiah(costMesin)}</td>
                </tr>`;
            });

            document.getElementById('total-factory-kwh').innerText = totalFactoryKwh.toFixed(2);
            document.getElementById('total-factory-cost').innerText = formatRupiah(totalFactoryCost);
        }

        function openProductionModal(machineId) {
            document.getElementById('inputProdMachineId').value = machineId;
            let sel = document.getElementById('inputProdSelect');
            sel.innerHTML = '';
            productList.forEach(prod => {
                let isSelected = (machineData[machineId].currentProduct === prod) ? 'selected' : '';
                sel.innerHTML += `<option value="${prod}" ${isSelected}>${prod}</option>`;
            });
            document.getElementById('updateProductionModal').classList.add('active');
        }

        function saveProductionUpdate() {
            let machineId = document.getElementById('inputProdMachineId').value;
            let selectedProduct = document.getElementById('inputProdSelect').value;
            
            if(machineData[machineId].breakdown.isActive) {
                alert("Mesin sedang Breakdown! Selesaikan Breakdown di menu Downtime terlebih dahulu.");
                return;
            }

            machineData[machineId].currentProduct = selectedProduct;

            // Simpan state "Set Produk" manual ke Firebase
            fetch('https://cmms-e41d0-default-rtdb.asia-southeast1.firebasedatabase.app/active_runs.json', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    machine: machineId,
                    product: selectedProduct,
                    timestamp: Date.now()
                })
            }).catch(e => console.error(e));
            
            let today = new Date();
            let tzOffset = today.getTimezoneOffset() * 60000;
            let currentTglIso = (new Date(Date.now() - tzOffset)).toISOString().slice(0, 10);
            
            let matchingSched = scheduleDataList.find(s => s.tglFull === currentTglIso && s.shift === currentActiveShift && s.mesin === machineId && s.produk.trim() === selectedProduct.trim());
            
            if(!matchingSched) {
                console.log(`Produk ${selectedProduct} tidak ada di jadwal, diubah secara manual.`);
            }

            closeModal('updateProductionModal');
            if(document.getElementById('page-production').classList.contains('active')) renderProductionTable();
            refreshDashboardUI(); 
            updateTampilanUI();
            alert(`Produksi Line ${machineId} berhasil diupdate menjadi: ${selectedProduct}`);
        }

        function switchWoTab(tab) {
            currentWoTab = tab;
            document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
            document.getElementById('tab-' + tab).classList.add('active');
            
            document.getElementById('btn-add-wo').style.display = (tab === 'manual') ? 'block' : 'none';
            renderWoUI();
        }

        function renderWoUI() {
            let countM = workOrders.manual.length;
            let countPrev = workOrders.preventive.length;
            let countPred = workOrders.predictive.length;
            let total = countM + countPrev + countPred;

            document.getElementById('badge-manual').innerText = countM;
            document.getElementById('badge-preventive').innerText = countPrev;
            document.getElementById('badge-predictive').innerText = countPred;

            let sbBadge = document.getElementById('sidebar-wo-badge');
            if (total > 0) {
                sbBadge.style.display = 'inline-block';
                sbBadge.innerText = total;
            } else {
                sbBadge.style.display = 'none';
            }

            if(document.getElementById('page-schedule-maintenance').classList.contains('active')) {
                let container = document.getElementById('wo-container');
                container.innerHTML = '';
                let list = workOrders[currentWoTab];

                if(list.length === 0) {
                    container.innerHTML = `<p style="color:#94a3b8; font-style:italic; padding: 20px;">Tidak ada Work Order ${currentWoTab} saat ini.</p>`;
                    return;
                }

                list.forEach((wo, index) => {
                    let borderColor = 'var(--accent-color)';
                    if(currentWoTab === 'preventive') borderColor = 'var(--warning)';
                    if(currentWoTab === 'predictive') borderColor = 'var(--danger)';

                    let title = wo.machine;
                    if(currentWoTab === 'predictive') title += ` - AI Alert (${wo.process})`;
                    else if(currentWoTab === 'preventive') title += ` - Schedule PM`;
                    else title += ` - Operator Request`;

                    let card = `
                    <div class="wo-card" style="border-top: 4px solid ${borderColor};">
                        <div>
                            <div class="wo-card-header">
                                <span>${title}</span>
                                <span style="font-size:0.8em; color:#94a3b8;">${wo.id}</span>
                            </div>
                            <div class="wo-card-body" style="white-space: pre-line;">${wo.task}</div>
                        </div>
                        <div class="wo-card-footer">
                            <button class="btn btn-success" onclick="selesaikanWO('${currentWoTab}', ${index})">
                                <i class="fa-solid fa-check"></i> Eksekusi Selesai
                            </button>
                        </div>
                    </div>`;
                    container.innerHTML += card;
                });
            }
        }

        function selesaikanWO(type, index) {
            if(confirm("Tandai Work Order ini telah selesai dieksekusi oleh teknisi?")) {
                let completedWo = workOrders[type][index];
                if (type === 'preventive') {
                    machineData[completedWo.machine].runningHours = 0; 
                }
                workOrders[type].splice(index, 1);
                autoCheckWO();
                renderDatabaseTable();
                if(currentMachine === completedWo.machine) refreshDashboardUI();
            }
        }

        function toggleWoMachineManual() {
            let val = document.getElementById('inputWoMachine').value;
            if(val === 'Lainnya') {
                document.getElementById('inputWoMachineManual').style.display = 'block';
            } else {
                document.getElementById('inputWoMachineManual').style.display = 'none';
            }
        }

        function saveManualWo() {
            let mac = document.getElementById('inputWoMachine').value;
            
            if (mac === 'Lainnya') {
                mac = document.getElementById('inputWoMachineManual').value.trim();
            }
            
            let dept = document.getElementById('inputWoDept').value;
            let deadline = document.getElementById('inputWoDeadline').value;
            let desc = document.getElementById('inputWoDesc').value.trim();
            
            if(!mac || !dept || !deadline || !desc) {
                return alert("Pilih mesin, departemen requestor, deadline, dan isi deskripsi keluhan terlebih dahulu!");
            }

            let newTask = `[Req: ${dept}] | Deadline: ${deadline}\nKeluhan: ${desc}`;

            let woEntry = {
                id: 'WO-M-' + Math.floor(Math.random() * 9000 + 1000),
                machine: mac,
                task: newTask,
                status: 'Menunggu Eksekusi',
                dept: dept,         
                deadline: deadline, 
                desc: desc          
            };

            workOrders.manual.push(woEntry);
            
            syncToGoogleSheets("addWo", woEntry);

            closeModal('addWoModal');
            renderWoUI();
            alert("Work Order Manual berhasil dibuat dan data siap dikirim!");
        }

        function toggleUnitManual() {
            let val = document.getElementById('logUnit').value;
            if(val === 'Lainnya') {
                document.getElementById('logUnitManual').style.display = 'block';
            } else {
                document.getElementById('logUnitManual').style.display = 'none';
            }
        }

        function calcLogbookTime() {
            let start = document.getElementById('logMulai').value;
            let end = document.getElementById('logSelesai').value;

            if(start && end) {
                let startTime = new Date(`1970-01-01T${start}:00`);
                let endTime = new Date(`1970-01-01T${end}:00`);
                
                let diffMs = endTime - startTime;
                if(diffMs < 0) {
                    diffMs += 24 * 60 * 60 * 1000; 
                }
                let diffMins = Math.round(diffMs / 60000);
                document.getElementById('logTotalWaktu').value = diffMins;
            }
        }

        function saveLogbook() {
            let tgl = document.getElementById('logTanggal').value;
            let shift = document.getElementById('logShift').value;
            let mesin = document.getElementById('logMesin').value;
            
            let unit = document.getElementById('logUnit').value;
            if(unit === 'Lainnya') {
                unit = document.getElementById('logUnitManual').value.trim();
            }

            let masalah = document.getElementById('logMasalah').value.trim();
            let penyebab = document.getElementById('logPenyebab').value.trim();
            let kategori = document.getElementById('logKategori').value.trim();
            let tindakan = document.getElementById('logTindakan').value.trim();
            let mulai = document.getElementById('logMulai').value;
            let selesai = document.getElementById('logSelesai').value;
            let totalWaktu = document.getElementById('logTotalWaktu').value;
            let hm = document.getElementById('logHourMeter').value || "-";
            let gantiPart = document.getElementById('logGantiPart').value.trim() || "-";
            let placement = document.getElementById('logPlacement').value.trim() || "-";
            let subPlacement = document.getElementById('logSubPlacement').value.trim() || "-";
            let statusPekerjaan = document.getElementById('logStatus').value;
            
            if(!tgl || !mesin || !unit || !masalah || !kategori || !mulai || !selesai) {
                return alert("Mohon lengkapi data Tanggal, Mesin, Unit, Kategori, Masalah, dan Waktu Pengerjaan!");
            }

            let logEntry = {
                tanggal: tgl,
                shift: shift,
                mesin: mesin,
                unit: unit,
                masalah: masalah,
                penyebab: penyebab,
                kategori: kategori,
                tindakan: tindakan,
                mulai: mulai,
                selesai: selesai,
                durasi: totalWaktu,
                hm: hm,
                part: gantiPart,
                placement: placement,
                subPlace: subPlacement,
                status: statusPekerjaan,
                timestamp: new Date().toISOString()
            };

            logbookData.unshift(logEntry);
            syncToGoogleSheets("addLogbook", logEntry); // SEND DATA

            closeModal('addLogbookModal');
            renderLogbookTable();
            alert("Laporan Logbook berhasil disimpan dan dikirim!");
        }

        function renderLogbookTable() {
            const tbody = document.getElementById('db-logbook-body');
            tbody.innerHTML = '';

            if(logbookData.length === 0) {
                tbody.innerHTML = `<tr><td colspan="16" style="text-align: center; color: #94a3b8; font-style: italic; padding: 20px;">Belum ada history perbaikan / data logbook...</td></tr>`;
                return;
            }

            logbookData.forEach(log => {
                let statusBg = log.status === 'Selesai' ? 'var(--success)' : 'var(--warning)';
                tbody.innerHTML += `
                    <tr>
                        <td>${log.tanggal}</td>
                        <td>Shift ${log.shift}</td>
                        <td><strong>${log.mesin}</strong></td>
                        <td>${log.unit}</td>
                        <td>${log.masalah}</td>
                        <td>${log.penyebab}</td>
                        <td><span style="font-size:0.85em; background:#f1f5f9; padding:4px 8px; border-radius:4px; border:1px solid #cbd5e1;">${log.kategori}</span></td>
                        <td>${log.tindakan}</td>
                        <td>${log.mulai}</td>
                        <td>${log.selesai}</td>
                        <td style="text-align: center; font-weight: bold; color: var(--danger);">${log.durasi} Min</td>
                        <td>${log.hm}</td>
                        <td>${log.part}</td>
                        <td>${log.placement}</td>
                        <td>${log.subPlace}</td>
                        <td style="text-align: center;">
                            <span style="padding: 4px 10px; border-radius: 6px; font-size: 0.85em; font-weight: bold; background: ${statusBg}; color: white;">
                                ${log.status}
                            </span>
                        </td>
                    </tr>
                `;
            });
        }

        function autoFillSho() {
            let shift = document.getElementById('shoShift').value;
            let findings = logbookData.filter(l => l.shift === shift).map(l => `* [${l.mesin}] ${l.masalah}`).join("\n");
            let pendings = logbookData.filter(l => l.shift === shift && l.status === 'Pending Job').map(l => `* [${l.mesin}] ${l.masalah}`).join("\n");
            
            document.getElementById('shoFinding').value = findings || "-";
            document.getElementById('shoPending').value = pendings || "-";
        }

        function saveSho() {
            let tgl = document.getElementById('shoTanggal').value;
            let shiftAwal = document.getElementById('shoShift').value;
            let shiftLanjut = document.getElementById('shoShiftNext').value;
            let tekAwal = document.getElementById('shoTeknisi').value.trim();
            let tekLanjut = document.getElementById('shoTeknisiNext').value.trim();
            let finding = document.getElementById('shoFinding').value.trim();
            let pending = document.getElementById('shoPending').value.trim();
            let tools = document.getElementById('shoTools').value;

            if(!tgl || !tekAwal || !tekLanjut) return alert("Tanggal dan Nama Teknisi (Shift Selesai & Penerima) wajib diisi!");

            let shoEntry = {
                tanggal: tgl,
                shift: shiftAwal,
                teknisi: tekAwal,            
                shift_lanjut: shiftLanjut,
                teknisi_lanjut: tekLanjut,  
                finding: finding,
                pending: pending,
                tools: tools,
                timestamp: new Date().toISOString()
            };

            shoData = []; 
            shoData.unshift(shoEntry); 

            logbookData = []; 

            syncToGoogleSheets("addSho", shoEntry); 

            closeModal('addShoModal');
            
            renderShoTable();
            renderLogbookTable(); 
            
            alert("Laporan Shift Handover (SHO) Berhasil Disimpan! Layar Logbook telah bersihkan untuk shift berikutnya.");
        }

        function renderShoTable() {
            const tbody = document.getElementById('db-sho-body');
            tbody.innerHTML = '';
            if(shoData.length === 0) {
                tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: #94a3b8; font-style: italic; padding: 20px;">Belum ada Laporan SHO...</td></tr>`;
                return;
            }
            shoData.forEach(s => {
                let toolsColor = s.tools.includes('LENGKAP') ? 'var(--success)' : 'var(--danger)';
                
                let htmlTeknisi = s.teknisi.replace(/\n/g, '<br>').replace(/\*/g, '');
                
                tbody.innerHTML += `
                    <tr>
                        <td>${s.tanggal} <br><strong>(Shift ${s.shift})</strong></td>
                        <td><strong>${htmlTeknisi}</strong></td>
                        <td style="white-space: pre-line;">${s.finding}</td>
                        <td style="white-space: pre-line; color: var(--danger); font-weight: 500;">${s.pending}</td>
                        <td style="text-align: center; color:${toolsColor}; font-weight:bold;">${s.tools}</td>
                    </tr>
                `;
            });
        }

        function initBreakdownFreq() {
            let container = document.getElementById('breakdown-freq-container');
            container.innerHTML = '';
            rawMachineList.forEach(mac => {
                if(breakdownFreq[mac] === undefined) breakdownFreq[mac] = 0;
                container.innerHTML += `
                    <div style="display:flex; flex-direction:column; align-items:center; padding: 15px; border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 8px; cursor: default;">
                        <span style="font-weight:bold; font-size: 1.1em; color: var(--text-dark);">${mac}</span>
                        <span style="color: var(--danger); font-size: 1.2em; font-weight: bold;" id="bd-count-${mac}">${breakdownFreq[mac]}x</span>
                    </div>
                `;
            });
        }

        function renderQualityTable() {
            let tbody = document.getElementById('sm-quality-body');
            tbody.innerHTML = '';

            if (scheduleDataList.length === 0) {
                tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; color: #94a3b8; font-style: italic; padding: 20px;">Belum ada data dari Schedule Produksi. Silakan isi data di menu Schedule Produksi terlebih dahulu!</td></tr>`;
                return;
            }

            scheduleDataList.forEach((d, index) => {
                let qualityVal = d.quality !== undefined ? d.quality : '0.00%';
                let accVal = d.accProduk !== undefined ? d.accProduk : '';

                tbody.innerHTML += `
                    <tr>
                        <td><strong>${d.bulan}</strong></td>
                        <td><strong>${d.tgl}</strong></td>
                        <td>${d.wt}</td>
                        <td style="color:blue; font-weight:bold;">${d.mesin}</td>
                        <td style="color:blue; text-align:left;">${d.produk}</td>
                        <td style="color:red; font-weight:bold;" id="qual-actual-val-${index}">${d.actual}</td>
                        <td>
                            <input type="number" id="qual-input-${index}" value="${accVal}" placeholder="Input ACC..." 
                                oninput="calculateQualityPercent(${index}, this.value)" 
                                style="width: 100%; padding: 8px; border: 1px solid #cbd5e1; border-radius: 6px; text-align: center; font-weight: bold; color: var(--purple);">
                        </td>
                        <td style="background: #f0fdf4; color: var(--success); font-weight: bold; font-size: 1.1em;" id="quality-res-${index}">${qualityVal}</td>
                    </tr>
                `;
            });
        }

        function calculateQualityPercent(index, value) {
            let entry = scheduleDataList[index];
            let acc = parseFloat(value) || 0;
            
            if (acc > entry.actual) {
                alert("Jumlah ACC Produk tidak boleh melebihi hasil Actual Output!");
                acc = entry.actual;
                document.getElementById(`qual-input-${index}`).value = acc;
            }

            entry.accProduk = acc;
            let percent = entry.actual > 0 ? (acc / entry.actual) * 100 : 0;
            entry.quality = percent.toFixed(2) + '%';
            
            let resEl = document.getElementById(`quality-res-${index}`);
            if(resEl) resEl.innerText = entry.quality;
        }

        function updateScheduleMaintenanceStats() {
            if(scheduleDataList.length === 0) {
                document.getElementById('sm-avail').innerText = "0%";
                document.getElementById('sm-perf').innerText = "0%";
                document.getElementById('sm-oee').innerText = "0%";
                return;
            }
            let sumAvail = 0, sumPerf = 0, sumOee = 0;
            scheduleDataList.forEach(d => {
                sumAvail += parseFloat(d.availMachine) || 0;
                sumPerf += parseFloat(d.perf) || 0;
                sumOee += parseFloat(d.oee) || 0;
            });
            let len = scheduleDataList.length;
            document.getElementById('sm-avail').innerText = (sumAvail/len).toFixed(2) + "%";
            document.getElementById('sm-perf').innerText = (sumPerf/len).toFixed(2) + "%";
            document.getElementById('sm-oee').innerText = (sumOee/len).toFixed(2) + "%";
        }

        function switchPage(pageId) {
            document.querySelectorAll('.page-content').forEach(p => p.classList.remove('active'));
            document.querySelectorAll('.nav-links li').forEach(l => l.classList.remove('active'));
            
            document.getElementById('page-' + pageId).classList.add('active');
            document.getElementById('nav-' + pageId).classList.add('active');

            const sidebar = document.getElementById('sidebar');
            const overlay = document.getElementById('sidebarOverlay');
            if(window.innerWidth <= 768) {
                sidebar.classList.remove('show');
                overlay.classList.remove('show');
            }

            if(pageId === 'dashboard') {
                document.getElementById('topbar-title').innerText = "Condition Based Monitoring";
                refreshDashboardUI();
            } else if (pageId === 'machine-list') {
                document.getElementById('topbar-title').innerText = "Manajemen Database Mesin";
                renderDatabaseTable(); 
            } else if (pageId === 'schedule-maintenance') {
                document.getElementById('topbar-title').innerText = "Schedule Maintenance & Work Orders";
                initBreakdownFreq();
                updateScheduleMaintenanceStats();
                renderQualityTable(); 
                renderWoUI();
            } else if (pageId === 'production') {
                document.getElementById('topbar-title').innerText = "Manajemen Lini Produksi & Shift";
                renderProductionTable();
            } else if (pageId === 'kpi-oee') {
                document.getElementById('topbar-title').innerText = "Input & Analisa Downtime";
                let sel = document.getElementById('bd-machine-select');
                sel.innerHTML = '';
                rawMachineList.forEach(id => {
                    sel.innerHTML += `<option value="${id}">${machineData[id].name}</option>`;
                });
                sel.value = currentMachine;
                updateBreakdownUI();
            } else if (pageId === 'electricity') {
                document.getElementById('topbar-title').innerText = "Finansial & Cost Konsumsi Listrik Pabrik";
                renderElectricityTable();
            } else if (pageId === 'logbook') {
                document.getElementById('topbar-title').innerText = "Catatan Logbook Technician & SHO";
                renderLogbookTable();
                renderShoTable();
            } else if (pageId === 'schedule') {
                document.getElementById('topbar-title').innerText = "Schedule Produksi & Parameter";
                initSchedulePage();
                renderScheduleTable();
            } else if (pageId === 'direct-labor') {
                document.getElementById('topbar-title').innerText = "Direct Labor Operator";
                renderDirectLaborTable();
            }
             else if (pageId === 'tampilan') {
                document.getElementById('topbar-title').innerText = "Tampilan Mesin Terintegrasi";
                let sel = document.getElementById('tampilan-machine-select');
                sel.innerHTML = '';
                rawMachineList.forEach(id => {
                    sel.innerHTML += `<option value="${id}">${machineData[id].name}</option>`;
                });
                sel.value = currentMachine;
                updateTampilanUI();
                
                // UBAHAN INTEGRASI INFLUX: Tarik histori jika halaman tampilan dibuka
                if (currentMachine) fetchHistoryFromLocal(currentMachine);
            }
        }

        function openModal(modalId) { 
            document.getElementById(modalId).classList.add('active'); 
            if (modalId === 'addWoModal') {
                let sel = document.getElementById('inputWoMachine');
                sel.innerHTML = '<option value="">-- Pilih Mesin --</option>';
                rawMachineList.forEach(id => {
                    sel.innerHTML += `<option value="${id}">${machineData[id].name}</option>`;
                });
                sel.innerHTML += '<option value="Lainnya">Lainnya (Ketik Manual)</option>';
                
                document.getElementById('inputWoMachineManual').style.display = 'none';
                document.getElementById('inputWoMachineManual').value = '';
                document.getElementById('inputWoDept').value = '';
                document.getElementById('inputWoDeadline').value = '';
                document.getElementById('inputWoDesc').value = '';

            } else if (modalId === 'addLogbookModal') {
                document.getElementById('logTanggal').valueAsDate = new Date();
                
                let selMesin = document.getElementById('logMesin');
                selMesin.innerHTML = '';
                rawMachineList.forEach(id => {
                    selMesin.innerHTML += `<option value="${id}">${id}</option>`;
                });

                let selUnit = document.getElementById('logUnit');
                selUnit.innerHTML = '<option value="">-- Pilih Unit --</option>';
                unitList.forEach(u => {
                    selUnit.innerHTML += `<option value="${u}">${u}</option>`;
                });
                selUnit.innerHTML += '<option value="Lainnya">Lainnya (Ketik Manual)</option>';
                
                document.getElementById('logUnitManual').style.display = 'none';
                document.getElementById('logUnitManual').value = '';

                document.getElementById('logMasalah').value = '';
                document.getElementById('logPenyebab').value = '';
                document.getElementById('logKategori').value = '';
                document.getElementById('logTindakan').value = '';
                document.getElementById('logMulai').value = '';
                document.getElementById('logSelesai').value = '';
                document.getElementById('logTotalWaktu').value = '';
                document.getElementById('logHourMeter').value = '';
                document.getElementById('logGantiPart').value = '';
                document.getElementById('logPlacement').value = '';
                document.getElementById('logSubPlacement').value = '';
            } else if (modalId === 'addShoModal') {
                document.getElementById('shoTanggal').valueAsDate = new Date();
                document.getElementById('shoTeknisi').value = '';
                document.getElementById('shoTeknisiNext').value = ''; 
                document.getElementById('shoTools').value = 'LENGKAP';
                autoFillSho();
            }
        }
        
        function closeModal(modalId) { 
            document.getElementById(modalId).classList.remove('active'); 
            if(modalId === 'addMachineModal') {
                document.getElementById('inputMachineId').value = '';
                document.getElementById('inputMachineName').value = '';
                document.querySelectorAll('.process-check').forEach(cb => cb.checked = false);
            } else if(modalId === 'addWoModal') {
                document.getElementById('inputWoMachine').value = '';
                document.getElementById('inputWoDesc').value = '';
            }
        }

        function renderDatabaseTable() {
            const tbody = document.getElementById('db-machine-body');
            tbody.innerHTML = '';
            rawMachineList.forEach(id => {
                let mData = machineData[id];
                let lifeBadgeClass = 'life-good';
                if(mData.runningHours >= 950) lifeBadgeClass = 'life-danger';
                else if(mData.runningHours >= 800) lifeBadgeClass = 'life-warn';

                tbody.innerHTML += `<tr>
                    <td><strong>${id}</strong></td>
                    <td>${mData.name}</td>
                    <td>${mData.processes.join(', ')}</td>
                    <td style="text-align: center;">
                        <span class="life-badge ${lifeBadgeClass}">${mData.runningHours} Jam</span>
                    </td>
                    <td style="text-align: center;">
                        <button class="btn btn-danger" onclick="deleteMachine('${id}')"><i class="fa-solid fa-trash"></i></button>
                    </td>
                </tr>`;
            });
        }

        function saveNewMachine() {
            let inputId = document.getElementById('inputMachineId').value.trim().toUpperCase();
            let inputName = document.getElementById('inputMachineName').value.trim();
            
            if(!inputId || !inputName) return alert("ID Mesin dan Nama Mesin tidak boleh kosong!");
            if(rawMachineList.includes(inputId)) return alert("Mesin ini sudah ada di database!");

            let selectedProcesses = [];
            document.querySelectorAll('.process-check:checked').forEach(cb => selectedProcesses.push(cb.value));
            if(selectedProcesses.length === 0) return alert("Pilih minimal satu proses!");

            let randomKw = parseFloat((Math.random() * 20 + 30).toFixed(2));

            rawMachineList.unshift(inputId); 
            breakdownFreq[inputId] = 0; 
            machineData[inputId] = { 
                name: inputName, 
                processes: selectedProcesses, 
                runningHours: 0,
                currentProduct: "IDLE / TIDAK PRODUKSI",
                lastProductBeforeBd: null,
                powerKw: randomKw,
                activeSecondsThisShift: 0,
                lastFB: undefined,
                breakdown: { isActive: false, category: null, startTime: null, accumulated: { production: 0, maintenance: 0, ppic: 0 } }
            };
            
            refreshDashboardUI(); 
            renderDatabaseTable(); 
            if(document.getElementById('page-production').classList.contains('active')) renderProductionTable();
            autoCheckWO(); 
            closeModal('addMachineModal');
        }

        function deleteMachine(id) {
            if(!confirm("Yakin ingin menghapus mesin " + id + "?")) return;
            rawMachineList = rawMachineList.filter(m => m !== id); 
            delete machineData[id];
            delete breakdownFreq[id]; 
            
            if(currentMachine === id && rawMachineList.length > 0) currentMachine = rawMachineList[0];

            workOrders.manual = workOrders.manual.filter(wo => wo.machine !== id);
            workOrders.preventive = workOrders.preventive.filter(wo => wo.machine !== id);
            workOrders.predictive = workOrders.predictive.filter(wo => wo.machine !== id);

            refreshDashboardUI();
            renderDatabaseTable();
            renderWoUI();
            if(document.getElementById('page-production').classList.contains('active')) renderProductionTable();
        }

        function refreshDashboardUI() {
            if(document.getElementById('kpi-total')) document.getElementById('kpi-total').innerText = rawMachineList.length;

            const selectElement = document.getElementById('machine-select');
            selectElement.innerHTML = '';
            rawMachineList.forEach(id => {
                selectElement.innerHTML += `<option value="${id}">${machineData[id].name}</option>`;
            });
            
            if(rawMachineList.length > 0) {
                if(!currentMachine || !rawMachineList.includes(currentMachine)) currentMachine = rawMachineList[0];
                selectElement.value = currentMachine;
                
                document.getElementById('display-machine-name').innerText = currentMachine;
                
                let runHours = machineData[currentMachine].runningHours;
                let dayColor = runHours >= 950 ? 'var(--danger)' : '#64748b';
                document.getElementById('machine-run-days').innerHTML = `(Telah beroperasi: <span style="color:${dayColor}; font-weight:bold;">${runHours} Jam</span>)`;
                
                document.getElementById('dash-shift-info').innerText = getCurrentShiftLabel();
                
                let prod = machineData[currentMachine].currentProduct;
                let prodEl = document.getElementById('dash-product-info');
                prodEl.innerText = prod;
                
                if (prod.includes("IDLE") || prod.includes("BREAKDOWN")) {
                    prodEl.style.color = 'var(--danger)';
                } else {
                    prodEl.style.color = 'var(--success)';
                }

            } else {
                currentMachine = "";
                document.getElementById('display-machine-name').innerText = "-";
                document.getElementById('machine-run-days').innerText = "";
                document.getElementById('dash-product-info').innerText = "-";
            }
            chartDataArus.fill(0); chartDataSuhu.fill(0); chartDataVib.fill(0);
        }

        function switchMachine() {
            currentMachine = document.getElementById('machine-select').value;
            refreshDashboardUI(); 
            updateBreakdownUI(); 
            updateTampilanUI();
            // UBAHAN INTEGRASI INFLUX: Tarik histori lagi saat mesin diganti manual
            fetchHistoryFromLocal(currentMachine);
        }

        let trendChart;
        const maxDataPoints = 15; 
        let timeLabels = Array(maxDataPoints).fill('');
        let chartDataArus = Array(maxDataPoints).fill(0);
        let chartDataSuhu = Array(maxDataPoints).fill(0);
        let chartDataVib = Array(maxDataPoints).fill(0);

        function initChart() {
            const ctx = document.getElementById('trendChart').getContext('2d');
            trendChart = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: timeLabels,
                    datasets: [
                        { label: 'Suhu Avg (°C)', borderColor: '#ef4444', backgroundColor: 'rgba(239, 68, 68, 0.1)', data: chartDataSuhu, tension: 0.4, fill: true, borderWidth: 2, pointRadius: 0, yAxisID: 'y' },
                        { label: 'Arus Avg (A)', borderColor: '#3b82f6', backgroundColor: 'transparent', data: chartDataArus, tension: 0.4, borderWidth: 2, pointRadius: 0, yAxisID: 'y' },
                        { label: 'Vibrasi Avg (mm/s)', borderColor: '#8b5cf6', backgroundColor: 'transparent', data: chartDataVib, tension: 0.4, borderWidth: 2, pointRadius: 0, borderDash: [5, 5], yAxisID: 'y1' }
                    ]
                },
                options: {
                    responsive: true, maintainAspectRatio: false, animation: { duration: 0 },
                    plugins: { legend: { position: 'top' } },
                    scales: {
                        y: { type: 'linear', position: 'left', min: 0, max: 100, grid: { borderDash: [5, 5] } },
                        y1: { type: 'linear', position: 'right', min: 0, max: 5, grid: { display: false } },
                        x: { grid: { display: false } }
                    }
                }
            });
            initBreakdownChart(); 
        }

        function getRandom(min, max) { return parseFloat((Math.random() * (max - min) + min).toFixed(2)); }
        function getStatusClass(val, type) {
            if (type === 'temp') return val < 50 ? 'status-good' : (val < 65 ? 'status-warn' : 'status-danger');
            if (type === 'vib') return val < 1.5 ? 'status-good' : (val < 2.5 ? 'status-warn' : 'status-danger');
            return 'status-good';
        }

        function liveUpdateDashboard() {
            if(document.getElementById('dash-shift-info')) {
                document.getElementById('dash-shift-info').innerText = getCurrentShiftLabel();
            }

            if(document.getElementById('page-dashboard').classList.contains('active') === false && document.getElementById('page-tampilan').classList.contains('active') === false) return;

            let now = new Date();
            let timeStr = now.getHours().toString().padStart(2, '0') + ':' + now.getMinutes().toString().padStart(2, '0') + ':' + now.getSeconds().toString().padStart(2, '0');

            if(document.getElementById('page-dashboard').classList.contains('active') && currentMachine) {
                const tbody = document.getElementById('table-body');
                tbody.innerHTML = '';
                
                let totalArus = 0, totalSuhu = 0, totalVib = 0;
                const processes = machineData[currentMachine].processes;
                
                let isIdle = (machineData[currentMachine].currentProduct.includes("IDLE") || machineData[currentMachine].currentProduct.includes("BREAKDOWN"));

                processes.forEach(process => {
                    let freq = isIdle ? 0 : getRandom(48.5, 50.5);
                    let current = isIdle ? 0 : getRandom(4.0, 15.0);
                    let temp = isIdle ? getRandom(28.0, 32.0) : getRandom(38.0, 68.0); 
                    let vib = isIdle ? 0 : getRandom(0.5, 2.8);
                    
                    let lifeHours = getProcessRemainingLife(currentMachine, process);
                    let lifeBadgeClass = 'life-good';
                    if (lifeHours <= 50) lifeBadgeClass = 'life-danger';
                    else if (lifeHours <= 150) lifeBadgeClass = 'life-warn';

                    totalArus += current; totalSuhu += temp; totalVib += vib;

                    let row = `<tr>
                        <td><strong>${process}</strong></td>
                        <td class="status-good">${freq}</td>
                        <td class="status-good">${current}</td>
                        <td class="${getStatusClass(temp, 'temp')}">${temp}</td>
                        <td class="${getStatusClass(vib, 'vib')}">${vib}</td>
                        <td><span class="life-badge ${lifeBadgeClass}">${lifeHours} Jam</span></td>
                    </tr>`;
                    tbody.innerHTML += row;
                });

                let avgArus = totalArus / processes.length;
                let avgSuhu = totalSuhu / processes.length;
                let avgVib = totalVib / processes.length;
                
                timeLabels.shift(); timeLabels.push(timeStr);
                chartDataArus.shift(); chartDataArus.push(avgArus);
                chartDataSuhu.shift(); chartDataSuhu.push(avgSuhu);
                chartDataVib.shift(); chartDataVib.push(avgVib); 

                trendChart.update();
            }

            if(document.getElementById('page-tampilan').classList.contains('active') && currentMachine) {
                let tData = machineData[currentMachine];
                let tIsIdle = tData.currentProduct.includes("IDLE") || tData.currentProduct.includes("BREAKDOWN");
                let idealSpeedVal = 0;
                
                if(!tIsIdle && typeof dataProduksi !== 'undefined') {
                    let pDetail = dataProduksi.find(item => item["NAMA MESIN"] === currentMachine && item["NAMA PRODUK"].trim() === tData.currentProduct.trim());
                    if(pDetail && pDetail["IDEAL SPEED"]) idealSpeedVal = parseFloat(pDetail["IDEAL SPEED"]);
                }
                
                let curSpeed = 0;
                
                if (realtimeDBData[currentMachine] && realtimeDBData[currentMachine].speed !== undefined) {
                    curSpeed = parseFloat(realtimeDBData[currentMachine].speed);
                } else {
                    curSpeed = tIsIdle ? 0 : getRandom(idealSpeedVal * 0.95, idealSpeedVal * 1.05);
                    if(!tIsIdle && idealSpeedVal === 0) curSpeed = getRandom(80, 100); 
                }

                // POST ke API Lokal DIHAPUS DARI SINI KARENA SUDAH DIPINDAHKAN KE pollRealtimeData()

                document.getElementById('tampilan-kecepatan').innerText = curSpeed.toFixed(1) + " m/min";
                
                // Mencegah memory leak: Hapus data terlama jika sudah melebihi 1000 titik (untuk Pan/Zoom aman)
                if (tampilanTimeLabels.length > 1000) {
                    tampilanTimeLabels.shift();
                    tampilanSpeedData.shift();
                }

                tampilanTimeLabels.push(timeStr);
                tampilanSpeedData.push(curSpeed);
                tampilanSpeedChartInstance.update();
                
                let tHoursActive = tData.activeSecondsThisShift / 3600;
                let tEstKwh = tData.powerKw * tHoursActive;
                let tCost = tEstKwh * tarifKwh;
                document.getElementById('tampilan-kwh').innerText = tEstKwh.toFixed(2) + " kWh";
                document.getElementById('tampilan-cost').innerText = formatRupiah(tCost);
            }
        }

        /* FUNGSI UNTUK KALKULASI DATA OEE & SCHEDULE */
        function initSchedulePage() {
            if(typeof dataProduksi === 'undefined') {
                console.warn("File dataProduksi.js belum ditemukan atau belum dimuat!");
                return;
            }

            let machines = [...new Set(dataProduksi.map(item => item["NAMA MESIN"]))];
            
            let selMac = document.getElementById('schedMachine');
            selMac.innerHTML = '';
            machines.forEach(m => {
                selMac.innerHTML += `<option value="${m}">${m}</option>`;
            });

            let now = new Date();
            let tzOffset = now.getTimezoneOffset() * 60000;
            let localISODate = (new Date(Date.now() - tzOffset)).toISOString().slice(0, 10);
            document.getElementById('schedTglInput').value = localISODate;
            document.getElementById('schedShiftInput').value = getCurrentShiftInfo();

            updateScheduleProducts();
        }

        function updateScheduleProducts() {
            let mac = document.getElementById('schedMachine').value;
            let prods = dataProduksi.filter(item => item["NAMA MESIN"] === mac);
            
            let selProd = document.getElementById('schedProduct');
            selProd.innerHTML = '';
            prods.forEach(p => {
                selProd.innerHTML += `<option value="${p["NAMA PRODUK"]}">${p["NAMA PRODUK"]}</option>`;
            });

            updateScheduleDetails();
        }

        function updateScheduleDetails() {
            let mac = document.getElementById('schedMachine').value;
            let prodName = document.getElementById('schedProduct').value;
            let detail = dataProduksi.find(item => item["NAMA MESIN"] === mac && item["NAMA PRODUK"] === prodName);
            
            if(detail) {
                document.getElementById('schedKodeMat').value = detail["KODE MATERIAL FG NEW"] || "-";
                document.getElementById('schedLebar').value = detail["LEBAR JUMBO (CM)"] || "-";
                
                document.getElementById('schedT100').innerText = detail["TARGET 100% (CRT)"] || "0";
                document.getElementById('schedT70').innerText = detail["TARGET 70% (CRT)"] || "0";
                
                let speed = parseFloat(detail["IDEAL SPEED"]);
                document.getElementById('schedSpeed').innerText = isNaN(speed) ? "-" : speed.toFixed(3);
            }
        }

        function calculateAndAddSchedule() {
            let tglVal = document.getElementById('schedTglInput').value;
            if(!tglVal) return alert("Tanggal wajib diisi!");
            
            let dateObj = new Date(tglVal);
            let bulanArr = ["JANUARI", "FEBRUARI", "MARET", "APRIL", "MEI", "JUNI", "JULI", "AGUSTUS", "SEPTEMBER", "OKTOBER", "NOVEMBER", "DESEMBER"];
            let bulanStr = bulanArr[dateObj.getMonth()];
            let tglStr = dateObj.getDate().toString().padStart(2, '0');

            let shiftFull = document.getElementById('schedShiftInput').value;
            let shiftVal = shiftFull.includes("1") ? "Shift 1" : (shiftFull.includes("2") ? "Shift 2" : "Shift 3");
            
            let target100 = parseFloat(document.getElementById('schedT100').innerText) || 0;
            let target70 = parseFloat(document.getElementById('schedT70').innerText) || 0;
            let idealSpeed = parseFloat(document.getElementById('schedSpeed').innerText) || 0;
            
            let mesin = document.getElementById('schedMachine').value;
            let produk = document.getElementById('schedProduct').value;
            let kodeMat = document.getElementById('schedKodeMat').value;
            let lebar = document.getElementById('schedLebar').value;

            let exists = scheduleDataList.find(s => s.tglFull === tglVal && s.shift === shiftVal && s.mesin === mesin && s.produk === produk);
            if(exists) return alert(`Penjadwalan untuk Mesin ${mesin} dengan produk ${produk} pada Tanggal ${tglVal} ${shiftVal} sudah ada!`);

            let existingCount = scheduleDataList.filter(s => s.tglFull === tglVal && s.shift === shiftVal && s.mesin === mesin).length;
            let isFirst = (existingCount === 0);

            let initialActual = 0;
            if (isFirst) {
                if (realtimeDBData[mesin] && realtimeDBData[mesin].actual !== undefined) {
                    initialActual = realtimeDBData[mesin].actual;
                } else if (machineData[mesin] && machineData[mesin].lastFB !== undefined) {
                    initialActual = machineData[mesin].lastFB;
                }
            }

            let workingTime = 480; 

            let newEntry = {
                idJadwal: Date.now(),
                tglFull: tglVal,
                bulan: bulanStr,
                tgl: tglStr,
                shift: shiftVal,
                wt: workingTime,
                mesin: mesin,
                produk: produk,
                lebar: lebar,
                t100: target100,
                t70: target70,
                speed: idealSpeed.toFixed(3),
                isFirst: isFirst, 
                
                actual: initialActual,
                dtProd: 0,
                dtMtc: 0,
                dtPpic: 0,
                
                eff: '0.00%',
                dtTotal: 0,
                pDtMtc: '0.00%',
                pDtAll: '0.00%',
                opTime: workingTime,
                availTime: workingTime,
                availMachine: '100.00%',
                perf: '0.00%',
                oee: '0.00%',
                accProduk: '',
                quality: '0.00%'
            };

            scheduleDataList.push(newEntry);
            
            // Simpan ke Firebase via POST
            fetch('https://cmms-e41d0-default-rtdb.asia-southeast1.firebasedatabase.app/schedules.json', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(newEntry)
            }).catch(err => console.error(err));

            let mData = machineData[mesin];
            if(mData && (mData.currentProduct.includes("IDLE") || mData.currentProduct.includes("BELUM ADA JADWAL"))) {
                mData.currentProduct = produk.trim();
            }

            // [TAMBAHAN] Paksa agar radio button ter-refresh saat ada jadwal baru
            if(document.getElementById('page-schedule').classList.contains('active')) renderScheduleTable();
            updateScheduleMaintenanceStats();
            
            alert(`Jadwal Prodsuksi ${mesin} berhasil ditambahkan! Data OEE akan terhitung Realtime sesuai Shift.`);
        }

        function renderScheduleTable() {
            let tbody = document.getElementById('db-schedule-body');
            tbody.innerHTML = '';
            
            if(scheduleDataList.length === 0) {
                tbody.innerHTML = `<tr><td colspan="24" style="text-align: center; color: #94a3b8; font-style: italic; padding: 20px;">Belum ada jadwal produksi yang ditambahkan...</td></tr>`;
                return;
            }

            let today = new Date();
            let tzOffset = today.getTimezoneOffset() * 60000;
            let currentTglIso = (new Date(Date.now() - tzOffset)).toISOString().slice(0, 10);

            // Menghitung berapa banyak produk yang dijadwalkan pada 1 mesin di shift ini
            let machineSchedCount = {};
            scheduleDataList.forEach(s => {
                if (s.tglFull === currentTglIso && s.shift === currentActiveShift) {
                    machineSchedCount[s.mesin] = (machineSchedCount[s.mesin] || 0) + 1;
                }
            });

            scheduleDataList.forEach((d, index) => {
                let mData = machineData[d.mesin];
                
                let isCurrentSchedule = (d.tglFull === currentTglIso && d.shift === currentActiveShift);
                let isRunning = (mData && mData.currentProduct.trim() === d.produk.trim()) ? 'checked' : '';
                
                let radioTitle = isCurrentSchedule ? 'title="Pilih untuk set mesin menjalankan produk ini"' : 'title="Hanya bisa dipilih pada hari & shift yang sesuai"';
                let selectorHtml = '';

                if (isCurrentSchedule) {
                    if (machineSchedCount[d.mesin] > 1) {
                        selectorHtml = `<input type="radio" name="run_machine_${d.mesin}" class="run-radio" ${isRunning} ${radioTitle} onchange="setRunningProduct(${index})">`;
                    } else {
                        selectorHtml = `<input type="radio" class="run-radio" checked disabled title="Otomatis berjalan karena hanya 1 produk pada shift ini">`;
                    }
                } else {
                    selectorHtml = `<input type="radio" disabled title="Hanya bisa dipilih pada hari & shift yang sesuai">`;
                }

                tbody.innerHTML += `
                    <tr>   
                        <td style="text-align: center; vertical-align: middle; width: 60px;">
                            ${selectorHtml}
                        </td>
                        <td><strong>${d.bulan}</strong></td>
                        <td><strong>${d.tgl}</strong></td>
                        <td style="color:#64748b; font-weight:bold;">${d.shift}</td>
                        <td style="color:red; font-weight:bold;">${d.wt}</td>
                        <td style="color:blue; font-weight:bold;">${d.mesin}</td>
                        <td style="color:blue; font-weight:bold;">${d.produk}</td>
                        <td style="background:#dcfce7; color:#047857; font-weight:bold;">${d.lebar}</td>
                        <td style="color:blue; font-weight:bold; font-style:italic;">${d.t100}</td>
                        <td style="color:blue; font-weight:bold; font-style:italic;">${d.t70}</td>
                        <td style="color:red; font-weight:bold; font-size: 1.1em; background:#fee2e2;" id="sched-actual-${index}">${d.actual}</td>
                        <td style="background:#e0f2fe; color:blue; font-weight:bold; font-size:1.1em;" id="sched-eff-${index}">${d.eff}</td>
                        <td style="color:#d946ef; font-weight:bold;" id="sched-dtprod-${index}">${d.dtProd}</td>
                        <td style="color:#d946ef; font-weight:bold;" id="sched-dtmtc-${index}">${d.dtMtc}</td>
                        <td style="color:#d946ef; font-weight:bold;" id="sched-dtppic-${index}">${d.dtPpic}</td>
                        <td style="color:red; font-weight:bold;" id="sched-dttotal-${index}">${d.dtTotal}</td>
                        <td style="color:red; font-weight:bold;" id="sched-pdtmtc-${index}">${d.pDtMtc}</td>
                        <td style="color:red; font-weight:bold;" id="sched-pdtall-${index}">${d.pDtAll}</td>
                        <td style="color:red; font-weight:bold;" id="sched-optime-${index}">${d.opTime}</td>
                        <td style="color:red; font-weight:bold;" id="sched-availtime-${index}">${d.availTime}</td>
                        <td style="color:#0284c7; font-weight:bold;" id="sched-speed-${index}">${d.speed}</td>
                        <td style="color:red; font-weight:bold;" id="sched-availm-${index}">${d.availMachine}</td>
                        <td style="background:#fef08a; color:#b45309; font-weight:bold;" id="sched-perf-${index}">${d.perf}</td>
                        <td style="background:#fef08a; color:#b45309; font-weight:bold; font-size:1.1em;" id="sched-oee-${index}">${d.oee}</td>
                    </tr>
                `;
            });
        }

        function renderDirectLaborTable() {
            const tbodyDL = document.getElementById('db-direct-labor-body');
            if (!tbodyDL) return;
            tbodyDL.innerHTML = '';

            let totalCostShiftIni = 0;

            if (scheduleDataList.length === 0) {
                tbodyDL.innerHTML = `<tr><td colspan="7" style="text-align: center; color: #94a3b8; font-style: italic; padding: 20px;">Belum ada jadwal produksi. Silakan isi data di menu Schedule Produksi terlebih dahulu!</td></tr>`;
                if(document.getElementById('total-dl-cost')) document.getElementById('total-dl-cost').innerText = "Rp 0";
                return;
            }

            let todayIso = (new Date(Date.now() - (new Date().getTimezoneOffset() * 60000))).toISOString().slice(0, 10);

            scheduleDataList.forEach(d => {
                let mData = machineData[d.mesin];
                let isActiveSchedule = (d.tglFull === todayIso && d.shift === currentActiveShift);
                
                let activeSec = 0, totalDtSec = 0;
                let statusLed = '<i class="fa-solid fa-circle" style="color:#94a3b8; font-size:0.6em;"></i> Selesai / Off';

                if (isActiveSchedule && mData) {
                    let isProductRunning = (mData.currentProduct.trim() === d.produk.trim());

                    let isIdle = mData.currentProduct.includes("IDLE");
                    let isBd = mData.currentProduct.includes("BREAKDOWN") || mData.breakdown.isActive;

                    if (!isProductRunning) {
                         statusLed = '<i class="fa-solid fa-circle" style="color:#64748b; font-size:0.6em;"></i> Standby (Produk Lain Running)';
                    } else if (isBd) {
                        statusLed = '<i class="fa-solid fa-circle" style="color:var(--danger); font-size:0.6em;"></i> Breakdown';
                    } else if (isIdle) {
                        statusLed = '<i class="fa-solid fa-circle" style="color:#f59e0b; font-size:0.6em;"></i> Idle / Standby';
                    } else {
                        statusLed = '<i class="fa-solid fa-circle" style="color:var(--success); font-size:0.6em;"></i> Menyala (Argometer Jalan)';
                    }

                    if(isProductRunning) {
                        activeSec = mData.activeSecondsThisShift;
                        totalDtSec = mData.breakdown.accumulated.production + mData.breakdown.accumulated.maintenance + mData.breakdown.accumulated.ppic;
                    } else {
                        activeSec = 0; 
                        totalDtSec = 0;
                    }

                } else {
                    activeSec = (d.opTime || 0) * 60;
                    totalDtSec = (d.dtTotal || 0) * 60;
                }

                let gajiEstimasi = activeSec * tarifPerDetikDL;
                if (isActiveSchedule) totalCostShiftIni += gajiEstimasi;

                tbodyDL.innerHTML += `<tr>
                    <td><strong>${d.tglFull}</strong><br><span style="font-size: 0.85em; color: #64748b;">${d.shift}</span></td>
                    <td><strong>${d.mesin}</strong></td>
                    <td>${statusLed}</td>
                    <td style="color: var(--accent-color); font-weight: 500;">${d.produk}</td>
                    <td style="text-align: center; font-family: monospace; font-size: 1.1em; color: var(--success);">${formatTime(activeSec)}</td>
                    <td style="text-align: center; font-family: monospace; font-size: 1.1em; color: var(--danger);">${formatTime(totalDtSec)}</td>
                    <td style="text-align: right; color: var(--text-dark); font-weight: bold; font-size: 1.1em;">${formatRupiah(gajiEstimasi)}</td>
                </tr>`;
            });

            if(document.getElementById('total-dl-cost')) document.getElementById('total-dl-cost').innerText = formatRupiah(totalCostShiftIni);
        }

        window.onload = () => {
            currentActiveShift = getCurrentShiftInfo(); 

            buildInitialMachineData();
            refreshDashboardUI();
            initChart();
            initTampilanCharts(); 
            autoCheckWO(); 
            renderLogbookTable(); 
            renderShoTable();

            // Panggil fungsi fetch data dari Firebase
            fetchSchedulesFromFirebase();

            setInterval(updateRealtimeClock, 1000);
            setInterval(pollRealtimeData, 1000); 
            setInterval(liveUpdateDashboard, 2000); 
        };