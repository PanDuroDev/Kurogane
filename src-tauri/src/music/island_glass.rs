//! The island's blur on Windows. CSS can only blur the island's own page, and
//! what is behind the island is the desktop: Windows alone can draw that. So
//! it hands over the picture behind the window, and the app finishes it with
//! the recipe of its own menus (macos-finish.css): `saturate(190%) blur(40px)`.
//! None of Windows' acrylic look (its tint, its grain) is used; the colour
//! over it is the page's (island.css).
//!
//! The page sends the pill's outline on every frame it moves, melted into the
//! screen's edge (goo-shape.ts), and the blur is cut to it, under the page. Where Windows can't do it (before
//! Windows 11, or with transparency effects off) the page is told, and the
//! pill is solid instead.
//!
//! Everything here lives on the main thread, which owns the window.

use std::cell::RefCell;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, WebviewWindow};
use windows::Foundation::{IPropertyValue, PropertyValue};
use windows::Graphics::{IGeometrySource2D, IGeometrySource2D_Impl};
use windows::Graphics::Effects::{
    IGraphicsEffect, IGraphicsEffectSource, IGraphicsEffectSource_Impl, IGraphicsEffect_Impl,
};
use windows::System::{DispatcherQueue, DispatcherQueueController};
use windows::UI::Composition::Desktop::DesktopWindowTarget;
use windows::UI::Composition::{
    CompositionEffectSourceParameter, CompositionPath, CompositionPathGeometry, Compositor, SpriteVisual,
};
use windows::UI::ViewManagement::UISettings;
use windows::Win32::Foundation::{E_BOUNDS, E_INVALIDARG, E_NOTIMPL};
use windows::Win32::Graphics::Direct2D::Common::{D2D1_FIGURE_BEGIN_FILLED, D2D1_FIGURE_END_CLOSED};
use windows::Win32::Graphics::Direct2D::{
    D2D1CreateFactory, ID2D1Factory, ID2D1Geometry, D2D1_FACTORY_TYPE_MULTI_THREADED,
};
use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_USE_HOSTBACKDROPBRUSH};
use windows::Win32::System::WinRT::Composition::ICompositorDesktopInterop;
use windows::Win32::System::WinRT::Graphics::Direct2D::{
    IGeometrySource2DInterop, IGeometrySource2DInterop_Impl, IGraphicsEffectD2D1Interop,
    IGraphicsEffectD2D1Interop_Impl, GRAPHICS_EFFECT_PROPERTY_MAPPING,
};
use windows::Win32::System::WinRT::{
    CreateDispatcherQueueController, DispatcherQueueOptions, DQTAT_COM_NONE, DQTYPE_THREAD_CURRENT,
};
use windows_core::{implement, Interface, Result, GUID, HSTRING, PCWSTR};
use windows_numerics::Vector2;

/// The menus' blur, in CSS pixels.
const BLUR: f32 = 40.0;
/// About how blurred the picture already is when Windows hands it over, in
/// physical pixels. Two blurs add up by their squares.
const GIVEN_BLUR: f32 = 30.0;
/// The menus' saturation.
const SATURATION: f32 = 1.9;
/// The menus lie on the app's dark pages; this may lie on a white one. A
/// little dimmer, the white words stay readable there.
const BRIGHTNESS: f32 = 0.8;

/// The window has its blur.
static ATTACHED: AtomicBool = AtomicBool::new(false);
/// "Transparency effects" in Windows' settings; energy saver turns them off too.
static EFFECTS_ON: AtomicBool = AtomicBool::new(true);

/// The pill's closed outlines, as points in CSS pixels from the window's corner.
pub type Outlines = Vec<Vec<(f32, f32)>>;

struct Glass {
    visual: SpriteVisual,
    outline: CompositionPathGeometry,
    shapes: ID2D1Factory,
    // Dropping these would take the picture off the window.
    _target: DesktopWindowTarget,
    _compositor: Compositor,
    _queue: Option<DispatcherQueueController>,
}

thread_local! {
    static GLASS: RefCell<Option<Glass>> = const { RefCell::new(None) };
}

/// Whether the desktop shows blurred behind the pill now.
pub fn is_on() -> bool {
    ATTACHED.load(Ordering::Relaxed) && EFFECTS_ON.load(Ordering::Relaxed)
}

/// Gives a new island window its blur; without it the pill stays solid.
pub fn attach(window: &WebviewWindow) {
    ATTACHED.store(false, Ordering::Relaxed);
    let island = window.clone();
    let _ = window.run_on_main_thread(move || {
        let glass = build(&island);
        ATTACHED.store(glass.is_ok(), Ordering::Relaxed);
        GLASS.with(|slot| *slot.borrow_mut() = glass.ok());
    });
}

/// Lets go of the blur before its window closes.
pub fn detach(window: &WebviewWindow) {
    ATTACHED.store(false, Ordering::Relaxed);
    let _ = window.run_on_main_thread(|| GLASS.with(|slot| drop(slot.borrow_mut().take())));
}

/// Follows Windows' "Transparency effects" setting.
pub fn check_effects(app: &AppHandle) {
    let on = UISettings::new().and_then(|settings| settings.AdvancedEffectsEnabled()).unwrap_or(true);
    if EFFECTS_ON.swap(on, Ordering::Relaxed) == on {
        return;
    }
    let _ = app.run_on_main_thread(move || {
        GLASS.with(|slot| {
            if let Some(glass) = slot.borrow().as_ref() {
                let _ = glass.visual.SetIsVisible(on);
            }
        });
    });
}

/// Moves the blur to the pill. `frame` is the window's size in CSS pixels.
pub fn follow(app: &AppHandle, outlines: Outlines, frame: (f64, f64), scale: f64) {
    let scale = scale as f32;
    let size = Vector2 { X: frame.0 as f32 * scale, Y: frame.1 as f32 * scale };
    let _ = app.run_on_main_thread(move || {
        GLASS.with(|slot| {
            if let Some(glass) = slot.borrow().as_ref() {
                let _ = place(glass, &outlines, size, scale);
            }
        });
    });
}

fn place(glass: &Glass, outlines: &Outlines, size: Vector2, scale: f32) -> Result<()> {
    glass.visual.SetSize(size)?;
    glass.outline.SetPath(&path(&glass.shapes, outlines, scale)?)
}

/// The outlines as a path the compositor can cut with, in physical pixels.
fn path(shapes: &ID2D1Factory, outlines: &Outlines, scale: f32) -> Result<CompositionPath> {
    let source: IGeometrySource2D = Geometry { geometry: drawn(shapes, outlines, scale)? }.into();
    CompositionPath::Create(&source)
}

fn drawn(shapes: &ID2D1Factory, outlines: &Outlines, scale: f32) -> Result<ID2D1Geometry> {
    // SAFETY: the path is filled and closed here, before anything reads it.
    unsafe {
        let geometry = shapes.CreatePathGeometry()?;
        let sink = geometry.Open()?;
        for outline in outlines {
            let points: Vec<Vector2> = outline.iter().map(|&(x, y)| Vector2 { X: x * scale, Y: y * scale }).collect();
            if let Some((first, rest)) = points.split_first() {
                sink.BeginFigure(*first, D2D1_FIGURE_BEGIN_FILLED);
                sink.AddLines(rest);
                sink.EndFigure(D2D1_FIGURE_END_CLOSED);
            }
        }
        sink.Close()?;
        geometry.cast()
    }
}

fn build(window: &WebviewWindow) -> Result<Glass> {
    let handle = window.hwnd().map_err(|_| windows_core::Error::from(E_INVALIDARG))?;
    let scale = window.scale_factor().unwrap_or(1.0) as f32;

    // The compositor needs a queue on its thread; it may have one already.
    let queue = if DispatcherQueue::GetForCurrentThread().is_ok() {
        None
    } else {
        let options = DispatcherQueueOptions {
            dwSize: std::mem::size_of::<DispatcherQueueOptions>() as u32,
            threadType: DQTYPE_THREAD_CURRENT,
            apartmentType: DQTAT_COM_NONE,
        };
        // SAFETY: the options are valid, and the controller is kept.
        Some(unsafe { CreateDispatcherQueueController(options)? })
    };

    let enabled: i32 = 1;
    // SAFETY: the window is alive on this thread, and `enabled` is the BOOL
    // this attribute takes. Before Windows 11 it is refused.
    unsafe {
        DwmSetWindowAttribute(
            handle,
            DWMWA_USE_HOSTBACKDROPBRUSH,
            (&raw const enabled).cast(),
            std::mem::size_of::<i32>() as u32,
        )?;
    }

    let compositor = Compositor::new()?;
    // SAFETY: as above. Not topmost: it lies under the page.
    let target = unsafe {
        compositor.cast::<ICompositorDesktopInterop>()?.CreateDesktopWindowTarget(handle, false)?
    };

    let behind = HSTRING::from("behind");
    let source: IGraphicsEffectSource = CompositionEffectSourceParameter::Create(&behind)?.cast()?;
    let blurred: IGraphicsEffect = Effect::blur(source, remaining_blur(scale)).into();
    let finished: IGraphicsEffect = Effect::colors(blurred.cast()?, color_matrix(SATURATION, BRIGHTNESS)).into();
    let brush = compositor.CreateEffectFactory(&finished)?.CreateBrush()?;
    brush.SetSourceParameter(&behind, &compositor.CreateHostBackdropBrush()?)?;

    // SAFETY: a plain call. Multithreaded: the compositor reads the paths on its own thread.
    let shapes: ID2D1Factory = unsafe { D2D1CreateFactory(D2D1_FACTORY_TYPE_MULTI_THREADED, None)? };
    // Empty until the page says where the pill is.
    let outline = compositor.CreatePathGeometryWithPath(&path(&shapes, &Vec::new(), 1.0)?)?;
    let visual = compositor.CreateSpriteVisual()?;
    visual.SetBrush(&brush)?;
    visual.SetClip(&compositor.CreateGeometricClipWithGeometry(&outline)?)?;
    visual.SetIsVisible(EFFECTS_ON.load(Ordering::Relaxed))?;
    target.SetRoot(&visual)?;

    Ok(Glass { visual, outline, shapes, _target: target, _compositor: compositor, _queue: queue })
}

/// What to add to the blur Windows gives, to reach the menus' own.
fn remaining_blur(scale: f32) -> f32 {
    let wanted = BLUR * scale;
    (wanted * wanted - GIVEN_BLUR * GIVEN_BLUR).max(0.0).sqrt()
}

/// CSS `saturate()` then `brightness()`, as Direct2D's 5×4 colour matrix:
/// a row for each colour coming in, a column for each going out.
fn color_matrix(saturation: f32, brightness: f32) -> [f32; 20] {
    const LUMA: [f32; 3] = [0.213, 0.715, 0.072];
    let mut matrix = [0.0; 20];
    for (input, luma) in LUMA.into_iter().enumerate() {
        for output in 0..3 {
            let own = if input == output { saturation } else { 0.0 };
            matrix[input * 4 + output] = (luma * (1.0 - saturation) + own) * brightness;
        }
    }
    matrix[15] = 1.0; // Alpha stays.
    matrix
}

/// A Direct2D path, handed over the way the compositor reads it.
#[implement(IGeometrySource2D, IGeometrySource2DInterop)]
struct Geometry {
    geometry: ID2D1Geometry,
}

impl IGeometrySource2D_Impl for Geometry_Impl {}

impl IGeometrySource2DInterop_Impl for Geometry_Impl {
    fn GetGeometry(&self) -> Result<ID2D1Geometry> {
        Ok(self.geometry.clone())
    }

    // The compositor falls back to the one above.
    fn TryGetGeometryUsingFactory(&self, _factory: windows_core::Ref<ID2D1Factory>) -> Result<ID2D1Geometry> {
        Err(E_NOTIMPL.into())
    }
}

#[derive(Clone, Copy)]
enum Setting {
    Number(f32),
    Choice(u32),
    Switch(bool),
    Matrix([f32; 20]),
}

/// One of Direct2D's effects, described the way the compositor reads it.
#[implement(IGraphicsEffect, IGraphicsEffectSource, IGraphicsEffectD2D1Interop)]
struct Effect {
    id: GUID,
    settings: Vec<Setting>,
    source: IGraphicsEffectSource,
}

impl Effect {
    /// CLSID_D2D1GaussianBlur: deviation, balanced quality, hard edges.
    fn blur(source: IGraphicsEffectSource, deviation: f32) -> Self {
        Self {
            id: GUID::from_u128(0x1feb6d69_2fe6_4ac9_8c58_1d7f93e7a6a5),
            settings: vec![Setting::Number(deviation), Setting::Choice(1), Setting::Choice(1)],
            source,
        }
    }

    /// CLSID_D2D1ColorMatrix: the matrix, premultiplied alpha, clamped.
    fn colors(source: IGraphicsEffectSource, matrix: [f32; 20]) -> Self {
        Self {
            id: GUID::from_u128(0x921f03d6_641c_47df_852d_b4bb6153ae11),
            settings: vec![Setting::Matrix(matrix), Setting::Choice(1), Setting::Switch(true)],
            source,
        }
    }
}

impl IGraphicsEffectSource_Impl for Effect_Impl {}

impl IGraphicsEffect_Impl for Effect_Impl {
    fn Name(&self) -> Result<HSTRING> {
        Ok(HSTRING::new())
    }

    fn SetName(&self, _name: &HSTRING) -> Result<()> {
        Ok(())
    }
}

impl IGraphicsEffectD2D1Interop_Impl for Effect_Impl {
    fn GetEffectId(&self) -> Result<GUID> {
        Ok(self.id)
    }

    // Only for settings animated by name; none is.
    fn GetNamedPropertyMapping(
        &self,
        _name: &PCWSTR,
        _index: *mut u32,
        _mapping: *mut GRAPHICS_EFFECT_PROPERTY_MAPPING,
    ) -> Result<()> {
        Err(E_INVALIDARG.into())
    }

    fn GetPropertyCount(&self) -> Result<u32> {
        Ok(self.settings.len() as u32)
    }

    fn GetProperty(&self, index: u32) -> Result<IPropertyValue> {
        let setting = self.settings.get(index as usize).ok_or(windows_core::Error::from(E_BOUNDS))?;
        let value = match setting {
            Setting::Number(value) => PropertyValue::CreateSingle(*value),
            Setting::Choice(value) => PropertyValue::CreateUInt32(*value),
            Setting::Switch(value) => PropertyValue::CreateBoolean(*value),
            Setting::Matrix(value) => PropertyValue::CreateSingleArray(value),
        }?;
        value.cast()
    }

    fn GetSource(&self, index: u32) -> Result<IGraphicsEffectSource> {
        if index == 0 { Ok(self.source.clone()) } else { Err(E_BOUNDS.into()) }
    }

    fn GetSourceCount(&self) -> Result<u32> {
        Ok(1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The colour a matrix makes of `color`.
    fn through(matrix: [f32; 20], color: [f32; 3]) -> [f32; 3] {
        std::array::from_fn(|output| (0..3).map(|input| color[input] * matrix[input * 4 + output]).sum())
    }

    #[test]
    fn grey_stays_grey_and_colours_grow_stronger() {
        let grey = through(color_matrix(SATURATION, 1.0), [0.5, 0.5, 0.5]);
        assert!(grey.iter().all(|channel| (channel - 0.5).abs() < 0.001), "{grey:?}");
        let red = through(color_matrix(SATURATION, 1.0), [0.6, 0.4, 0.4]);
        assert!(red[0] > 0.6 && red[1] < 0.4, "{red:?}");
        let white = through(color_matrix(SATURATION, BRIGHTNESS), [1.0, 1.0, 1.0]);
        assert!(white.iter().all(|channel| (channel - BRIGHTNESS).abs() < 0.001), "{white:?}");
    }

    #[test]
    fn the_two_blurs_add_up_to_the_menus_own() {
        for scale in [1.0, 1.5, 2.0] {
            assert!((remaining_blur(scale).hypot(GIVEN_BLUR) - BLUR * scale).abs() < 0.01);
        }
        assert_eq!(remaining_blur(0.5), 0.0, "never less than Windows gives");
    }

    #[test]
    fn an_outline_becomes_a_path_in_physical_pixels() {
        // SAFETY: plain calls on objects made here.
        unsafe {
            let shapes: ID2D1Factory = D2D1CreateFactory(D2D1_FACTORY_TYPE_MULTI_THREADED, None).unwrap();
            let square = vec![vec![(10.0, 0.0), (30.0, 0.0), (30.0, 20.0), (10.0, 20.0)]];
            let bounds = drawn(&shapes, &square, 1.5).unwrap().GetBounds(None).unwrap();
            assert_eq!((bounds.left, bounds.top, bounds.right, bounds.bottom), (15.0, 0.0, 45.0, 30.0));
            assert!(path(&shapes, &Vec::new(), 1.0).is_ok(), "nothing to show yet");
        }
    }

    /// Asks Windows for the effect itself, as building the glass does.
    #[test]
    fn the_effect_describes_itself() {
        let source: IGraphicsEffectSource =
            CompositionEffectSourceParameter::Create(&HSTRING::from("behind")).unwrap().cast().unwrap();
        let effect: IGraphicsEffect = Effect::colors(source, color_matrix(SATURATION, BRIGHTNESS)).into();
        let effect: IGraphicsEffectD2D1Interop = effect.cast().unwrap();
        // SAFETY: calls on an object made just above.
        unsafe {
            assert_eq!(effect.GetPropertyCount().unwrap(), 3);
            assert_eq!(effect.GetSourceCount().unwrap(), 1);
            assert_eq!(effect.GetProperty(1).unwrap().GetUInt32().unwrap(), 1);
            assert!(effect.GetProperty(2).unwrap().GetBoolean().unwrap());
            assert!(effect.GetProperty(3).is_err());
        }
    }
}
