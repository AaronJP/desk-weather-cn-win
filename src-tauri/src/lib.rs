use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Manager};

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

// 前端复用 Linux 版 weather.js，网络请求统一走这里，彻底绕开 WebView 的 CORS 限制
#[tauri::command]
async fn http_get(url: String, headers: HashMap<String, String>) -> Result<Value, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
        .build()
        .map_err(|e| e.to_string())?;
    let mut request = client
        .get(&url)
        .header("Accept", "*/*")
        .header("Accept-Language", "zh-CN,zh;q=0.9");
    for (key, value) in headers {
        request = request.header(key, value);
    }
    let response = request.send().await.map_err(|e| e.to_string())?;
    let status = response.status().as_u16();
    let text = response.text().await.map_err(|e| e.to_string())?;
    Ok(json!({ "status": status, "text": text }))
}

#[tauri::command]
fn load_config(app: AppHandle) -> Result<String, String> {
    let path = data_dir(&app)?.join("config.json");
    Ok(fs::read_to_string(path).unwrap_or_else(|_| "{}".to_string()))
}

#[tauri::command]
fn save_config(app: AppHandle, content: String) -> Result<(), String> {
    let path = data_dir(&app)?.join("config.json");
    fs::write(path, content).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_bounds(app: AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
    let path = data_dir(&app)?.join("window.json");
    fs::write(path, json!({ "x": x, "y": y, "w": w, "h": h }).to_string())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn load_bounds(app: AppHandle) -> Result<Option<Value>, String> {
    let path = data_dir(&app)?.join("window.json");
    if let Ok(text) = fs::read_to_string(path) {
        if let Ok(v) = serde_json::from_str::<Value>(&text) {
            return Ok(Some(v));
        }
    }
    Ok(None)
}

#[cfg(windows)]
fn run_reg(args: &[&str]) -> Result<std::process::Output, String> {
    use std::os::windows::process::CommandExt;
    // GUI 程序直接启动 reg.exe 会闪出黑色控制台窗口；CREATE_NO_WINDOW 彻底抑制
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    std::process::Command::new("reg")
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_autostart(enabled: bool) -> Result<bool, String> {
    #[cfg(windows)]
    {
        let key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
        let output = if enabled {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let value = format!("\"{}\"", exe.display());
            run_reg(&["add", key, "/v", "DeskWeatherCN", "/t", "REG_SZ", "/d", &value, "/f"])?
        } else {
            run_reg(&["delete", key, "/v", "DeskWeatherCN", "/f"])?
        };
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).to_string());
        }
        Ok(enabled)
    }
    #[cfg(not(windows))]
    {
        let _ = enabled;
        Ok(false)
    }
}

#[tauri::command]
fn get_autostart() -> Result<bool, String> {
    #[cfg(windows)]
    {
        let key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
        let output = run_reg(&["query", key, "/v", "DeskWeatherCN"])?;
        Ok(output.status.success())
    }
    #[cfg(not(windows))]
    {
        Ok(false)
    }
}

// 用系统默认浏览器打开项目主页 / 上游仓库等外链（不弹控制台窗口）
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("invalid url".to_string());
    }
    #[cfg(windows)]
    {
        use windows::core::PCWSTR;
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        let op: Vec<u16> = "open\0".encode_utf16().collect();
        let target: Vec<u16> = url.encode_utf16().chain(std::iter::once(0)).collect();
        let ret = unsafe {
            ShellExecuteW(
                None,
                PCWSTR::from_raw(op.as_ptr()),
                PCWSTR::from_raw(target.as_ptr()),
                None,
                None,
                SW_SHOWNORMAL,
            )
        };
        if (ret.0 as isize) <= 32 {
            return Err("failed to open url".to_string());
        }
    }
    Ok(())
}

#[tauri::command]
fn exit_app(app: AppHandle) {
    app.exit(0);
}

// 读取桌面图标的屏幕区域，供前端把卡片放到不与图标重叠的空白处。
// Windows 的壁纸与图标都由全屏 SHELLDLL_DefView 绘制，任何挂在它下面的窗口都会完全不可见；
// 因此不把卡片压到图标层之下，而是让卡片可见、不抢焦点、不遮挡其它程序，并避开图标摆放。
#[tauri::command]
fn get_icon_rects() -> Result<Vec<(i32, i32, i32, i32)>, String> {
    #[cfg(windows)]
    unsafe {
        use windows::core::PCWSTR;
        use windows::Win32::Foundation::{LPARAM, POINT, WPARAM};
        use windows::Win32::System::Diagnostics::Debug::ReadProcessMemory;
        use windows::Win32::System::Memory::{
            VirtualAllocEx, VirtualFreeEx, MEM_COMMIT, MEM_RESERVE, MEM_RELEASE, PAGE_READWRITE,
        };
        use windows::Win32::System::Threading::{
            OpenProcess, PROCESS_VM_OPERATION, PROCESS_VM_READ, PROCESS_VM_WRITE,
        };
        use windows::Win32::UI::Controls::{LVM_GETITEMCOUNT, LVM_GETITEMPOSITION};
        use windows::Win32::UI::WindowsAndMessaging::{
            FindWindowExW, FindWindowW, GetWindowThreadProcessId, SendMessageW,
        };

        let mut out = Vec::new();
        let prog_cls: Vec<u16> = "Progman\0".encode_utf16().collect();
        let prog_title: Vec<u16> = "Program Manager\0".encode_utf16().collect();
        let Ok(progman) =
            FindWindowW(PCWSTR::from_raw(prog_cls.as_ptr()), PCWSTR::from_raw(prog_title.as_ptr()))
        else {
            return Ok(out);
        };
        let def_cls: Vec<u16> = "SHELLDLL_DefView\0".encode_utf16().collect();
        let Ok(defview) = FindWindowExW(Some(progman), None, PCWSTR::from_raw(def_cls.as_ptr()), None)
        else {
            return Ok(out);
        };
        let list_cls: Vec<u16> = "SysListView32\0".encode_utf16().collect();
        let Ok(listview) = FindWindowExW(Some(defview), None, PCWSTR::from_raw(list_cls.as_ptr()), None)
        else {
            return Ok(out);
        };

        let mut pid = 0u32;
        GetWindowThreadProcessId(listview, Some(&mut pid));
        if pid == 0 {
            return Ok(out);
        }
        let Ok(process) = OpenProcess(
            PROCESS_VM_OPERATION | PROCESS_VM_READ | PROCESS_VM_WRITE,
            false,
            pid,
        ) else {
            return Ok(out);
        };
        let remote = VirtualAllocEx(
            process,
            None,
            std::mem::size_of::<POINT>(),
            MEM_COMMIT | MEM_RESERVE,
            PAGE_READWRITE,
        );
        if remote.is_null() {
            return Ok(out);
        }
        let count = SendMessageW(listview, LVM_GETITEMCOUNT, None, None).0 as i32;
        for i in 0..count.min(200) {
            let _ = SendMessageW(
                listview,
                LVM_GETITEMPOSITION,
                Some(WPARAM(i as usize)),
                Some(LPARAM(remote as isize)),
            );
            let mut pt = POINT::default();
            let mut read = 0usize;
            if ReadProcessMemory(
                process,
                remote,
                &mut pt as *mut _ as *mut core::ffi::c_void,
                std::mem::size_of::<POINT>(),
                Some(&mut read),
            )
            .is_ok()
                && read == std::mem::size_of::<POINT>()
            {
                out.push((pt.x, pt.y, pt.x + 76, pt.y + 80));
            }
        }
        let _ = VirtualFreeEx(process, remote, 0, MEM_RELEASE);
        Ok(out)
    }
    #[cfg(not(windows))]
    {
        Ok(Vec::new())
    }
}

// WebView 就绪后由前端调用，确保不抢焦点、不出现在任务栏 / Alt-Tab
#[tauri::command]
fn apply_widget_style(app: AppHandle) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows::Win32::UI::WindowsAndMessaging::{
            GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        };
        let win = app
            .get_webview_window("main")
            .ok_or_else(|| "main window not found".to_string())?;
        let hwnd = win.hwnd().map_err(|e| e.to_string())?;
        unsafe {
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let _ = SetWindowLongPtrW(
                hwnd,
                GWL_EXSTYLE,
                ex | (WS_EX_NOACTIVATE.0 as isize) | (WS_EX_TOOLWINDOW.0 as isize),
            );
        }
    }
    #[cfg(not(windows))]
    {
        let _ = app;
    }
    Ok(())
}

// 已弃用：窗口层级由 tauri.conf.json 的 alwaysOnBottom + skipTaskbar 以及
// 前端的 setAlwaysOnTop / setAlwaysOnBottom 管理。
// 切勿 SetParent 到 Progman / SHELLDLL_DefView：这两个窗口负责绘制壁纸与图标，
// 排在它们之下的窗口会完全不可见，若再配合鼠标钩子就会出现“看不见却挡鼠标”。
#[tauri::command]
fn set_desktop_layer(_app: AppHandle, _attach: bool) -> Result<(), String> {
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if let Ok(dir) = data_dir(app.handle()) {
                let path = dir.join("window.json");
                if let Ok(text) = fs::read_to_string(path) {
                    if let Ok(v) = serde_json::from_str::<Value>(&text) {
                        let get = |k: &str| v.get(k).and_then(|n| n.as_f64());
                        if let (Some(x), Some(y), Some(w), Some(h)) =
                            (get("x"), get("y"), get("w"), get("h"))
                        {
                            // 旧版本可能把展开页尺寸写进缓存，启动时归位为小卡片尺寸
                            let (w, h) = if w > 460.0 || h > 360.0 {
                                (382.0, 243.0)
                            } else {
                                (w, h)
                            };
                            if let Some(win) = app.get_webview_window("main") {
                                let _ = win.set_position(tauri::PhysicalPosition { x, y });
                                let _ = win.set_size(tauri::PhysicalSize { width: w, height: h });
                            }
                        }
                    }
                }
            }
            // 只加不抢焦点 / 不进任务栏的扩展样式，不改动父窗口或 Z 序，
            // 保证卡片始终可见、可交互，且不会遮挡其它应用程序。
            #[cfg(windows)]
            if let Some(win) = app.get_webview_window("main") {
                if let Ok(hwnd) = win.hwnd() {
                    unsafe {
                        use windows::Win32::UI::WindowsAndMessaging::{
                            GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_NOACTIVATE,
                            WS_EX_TOOLWINDOW,
                        };
                        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
                        let _ = SetWindowLongPtrW(
                            hwnd,
                            GWL_EXSTYLE,
                            ex | (WS_EX_NOACTIVATE.0 as isize) | (WS_EX_TOOLWINDOW.0 as isize),
                        );
                    }
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            http_get,
            load_config,
            save_config,
            save_bounds,
            load_bounds,
            set_autostart,
            get_autostart,
            get_icon_rects,
            apply_widget_style,
            set_desktop_layer,
            open_url,
            exit_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running desk weather");
}
